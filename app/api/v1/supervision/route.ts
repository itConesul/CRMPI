/**
 * GET /api/v1/supervision — painel de supervisão (spec 72b, T1).
 *
 * Piso `manager` (Q-1). A leitura é `fn_painel_supervisao`, `SECURITY INVOKER`,
 * chamada com o client do USUÁRIO (cookie): o alcance (unidade, departamento,
 * modo own*) vem da RLS de quem vê. Nunca o admin client para os números — ele
 * bypassa a RLS e o gerente de uma unidade veria a organização inteira.
 * Organização da org ativa validada pelo `requireRole`, nunca do corpo ou da
 * query. Leitura pura: sem auditoria (RNF-02).
 *
 * A REGRA DA FILA NÃO MORA AQUI. A rota resolve o fato org-wide
 * (`orgTemAutomatico`) e o converte pelo MESMO `comandosDaFila` da rota de
 * contadores (CA-02). O parâmetro da função é o INVERSO do fato: organização sem
 * automático no ar => a Fila inclui o comando automático. Escrever
 * `p_fila_inclui_automatico: automaticoDaOrg` direto trocaria os dois casos.
 *
 * VOLUME (05-revisao.md, risco 4). Acima do limite provisório decidido pelo dono
 * na #72 (2026-12-18: 4 000 conversas com o acesso por unidade ligado, 12 000
 * desligado) a leitura estoura o `statement_timeout` do papel `authenticated`. A
 * rota devolve `422 painel_acima_do_limite`, sem número nenhum: o painel falha à
 * vista em vez de mostrar contagem parcial ou zero.
 *
 * 422 E NÃO 503 (corrigido na T2). A T1 respondia 503, e 503 é o status que as
 * DUAS camadas do cliente repetem sozinhas: o `apiClient` (3 tentativas,
 * `lib/api/client.ts`) e o `retry` padrão do TanStack (`lib/query/client.ts`,
 * mais 2). Cada tentativa é uma leitura de ~8 s que vai estourar de novo, então
 * uma carga do painel virava até 9 leituras pesadas e ~1 min de espera para dar
 * o mesmo erro. Acima do limite não é indisponibilidade passageira: é a mesma
 * recusa a cada pedido, até o volume ou a função mudarem.
 */
import type { NextRequest } from "next/server";

import { orgTemAutomatico } from "@/lib/ai/agents/org-tem-automatico";
import { requestIdDe } from "@/lib/api/request-id";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { comandosDaFila } from "@/lib/inbox/comando-da-conversa";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";
import { nomesDosAtendentes } from "@/lib/users/nome-do-atendente";

export const dynamic = "force-dynamic";

/** SQLSTATE `query_canceled`: o `statement_timeout` cancelou a leitura. */
const STATEMENT_TIMEOUT = "57014";

interface OperadorDoBanco {
  user_id: string;
  online: boolean;
  chats_abertos: number;
  tme_medio_segundos: number | null;
  sessoes_com_resposta: number;
}

interface PainelDoBanco {
  na_fila: number;
  em_atendimento: number;
  finalizados_hoje: number;
  tme_medio_segundos: number | null;
  sessoes_com_resposta: number;
  operadores: OperadorDoBanco[];
}

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = requestIdDe(req);

  const authz = await requireRole("manager", { requestId, resource: "supervision" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const org = authz.org.orgId;

  const supabase = await createClient();

  const automaticoDaOrg = await orgTemAutomatico(supabase, org);
  const filaIncluiAutomatico = comandosDaFila(automaticoDaOrg).includes("automatico");

  const { data, error } = await supabase.rpc("fn_painel_supervisao", {
    p_org: org,
    p_fila_inclui_automatico: filaIncluiAutomatico,
  });

  if (error) {
    if (error.code === STATEMENT_TIMEOUT) {
      logger.warn("[supervision] leitura do painel estourou o statement_timeout", {
        organization_id: org,
        request_id: requestId,
      });
      return fail(
        "painel_acima_do_limite",
        t(
          "A organização tem mais conversas do que o painel consegue ler a tempo. Os números não foram mostrados para não exibir uma contagem incompleta.",
        ),
        422,
        { requestId },
      );
    }
    return fail("internal_error", error.message, 500, { requestId });
  }

  const painel = data as unknown as PainelDoBanco;
  const ids = painel.operadores.map((o) => o.user_id);

  // A última atividade fica ao lado do Online/Offline (design §2, Operadores):
  // sem o heartbeat do #310, "Offline" pode ser alguém com o sistema aberto, e o
  // horário deixa o gerente julgar. É cortesia: falhar aqui não derruba o painel.
  const [nomes, presenca] = await Promise.all([
    nomesDosAtendentes(ids),
    ids.length === 0
      ? Promise.resolve({ data: [], error: null })
      : supabase
          .from("attendant_availability")
          .select("user_id, last_heartbeat_at")
          .eq("organization_id", org),
  ]);

  if (presenca.error) {
    logger.warn("[supervision] última atividade não lida", {
      organization_id: org,
      request_id: requestId,
      erro: presenca.error.message,
    });
  }
  const ultimaAtividade = new Map(
    ((presenca.data ?? []) as { user_id: string; last_heartbeat_at: string | null }[]).map((p) => [
      p.user_id,
      p.last_heartbeat_at,
    ]),
  );

  return ok(
    {
      ...painel,
      operadores: painel.operadores.map((o) => ({
        ...o,
        name: nomes.get(o.user_id) ?? null,
        last_heartbeat_at: ultimaAtividade.get(o.user_id) ?? null,
      })),
    },
    { requestId },
  );
}
