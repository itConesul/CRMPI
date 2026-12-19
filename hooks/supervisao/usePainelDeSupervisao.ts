"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo } from "react";

import { useRealtimeChannel } from "@/hooks/realtime/useRealtimeChannel";
import { apiClient } from "@/lib/api/client";
import { agruparRecargas } from "@/lib/realtime/agrupar-recargas";

/** O que `GET /api/v1/supervision` devolve (spec 72b, design §Contrato da API). */
export interface OperadorDoPainel {
  user_id: string;
  /** `null` declarado: self-host sem service role, ou lookup que falhou. */
  name: string | null;
  online: boolean;
  /** Último sinal de vida do atendente; `null` quando nunca houve ou não deu para ler. */
  last_heartbeat_at: string | null;
  chats_abertos: number;
  /** TME corrido: do pedido à primeira resposta de pessoa, sem descontar o que está fora do expediente. */
  tme_medio_segundos: number | null;
  /** O mesmo TME contando só o que cai no expediente da organização (CA-16); igual ao corrido sem expediente. */
  tme_expediente_medio_segundos?: number | null;
  sessoes_com_resposta: number;
}

export interface PainelDeSupervisao {
  na_fila: number;
  em_atendimento: number;
  finalizados_hoje: number;
  tme_medio_segundos: number | null;
  tme_expediente_medio_segundos?: number | null;
  /** A organização tem expediente válido? Se não, o TME no expediente É o corrido e não se mostra duas vezes. */
  expediente_configurado?: boolean;
  sessoes_com_resposta: number;
  operadores: OperadorDoPainel[];
}

export const CHAVE_DO_PAINEL = ["supervision"] as const;

/**
 * Presença e TME não estão na publicação do Realtime (`attendant_availability` e
 * `demandas`; mudar isso é schema, Q-6). Eles chegam por esta releitura.
 */
export const INTERVALO_DO_PAINEL_MS = 30_000;

/**
 * O painel ao vivo (RF-08), com as duas fontes que o design decidiu:
 *
 * - **Conversas:** Realtime de `conversations`. A assinatura herda a RLS de quem
 *   vê, como a do inbox, então o gerente de uma unidade só é avisado do que conta
 *   para ele. Rajadas viram UMA releitura a cada 2 s (`agruparRecargas`).
 * - **Presença e TME:** releitura a cada 30 s, **só com a aba visível**
 *   (`refetchIntervalInBackground: false`). `useRefetchDeSeguranca` não serve
 *   aqui: o intervalo dele roda com a aba oculta também.
 *
 * **Uma leitura em voo por vez** (risco 4 do `05-revisao.md`). Perto do limite de
 * volume a leitura leva ~8 s. A releitura do intervalo já reaproveita a que está
 * em voo; a do Realtime precisa de `cancelRefetch: false`, porque o padrão do
 * `invalidateQueries` CANCELA a que está em voo e recomeça: numa organização
 * movimentada, com mudança a cada poucos segundos, o painel nunca terminaria.
 */
export function usePainelDeSupervisao(orgId: string | null) {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: CHAVE_DO_PAINEL,
    queryFn: () => apiClient.get<{ data: PainelDeSupervisao }>("/api/v1/supervision"),
    enabled: !!orgId,
    refetchInterval: INTERVALO_DO_PAINEL_MS,
    refetchIntervalInBackground: false,
    // Nenhum erro desta rota melhora sendo repetido no mesmo segundo: acima do
    // limite de volume ela recusa de novo, depois de mais ~8 s de leitura.
    retry: false,
  });

  const agrupador = useMemo(
    () =>
      agruparRecargas(() => {
        void qc.invalidateQueries({ queryKey: CHAVE_DO_PAINEL }, { cancelRefetch: false });
      }, 2_000),
    [qc],
  );
  useEffect(() => () => agrupador.cancelar(), [agrupador]);
  const onChange = useCallback(() => agrupador.avisar(), [agrupador]);

  const { status: realtimeStatus } = useRealtimeChannel({
    name: orgId ? `supervisao-${orgId}` : "supervisao-disabled",
    postgresChanges: orgId
      ? {
          event: "*",
          schema: "public",
          table: "conversations",
          filter: `organization_id=eq.${orgId}`,
        }
      : undefined,
    onChange,
    enabled: !!orgId,
  });

  return { ...query, realtimeStatus };
}
