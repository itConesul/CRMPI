"use client";
import { useEffect } from "react";

import { apiClient } from "@/lib/api/client";

/** O cron derruba quem passa de 15min sem sinal; a cada 60s são ~15 chances de renovar antes. */
export const HEARTBEAT_INTERVALO_MS = 60_000;

/**
 * Renova o sinal de vida do atendente (AT-08) enquanto o app está aberto.
 *
 * Quem decide se há o que renovar é o servidor: ele só toca a linha de quem já
 * está Online. O cliente não precisa saber o estado — e não pode ligar ninguém
 * por aqui. Falha de rede é engolida: o próximo tick tenta de novo, e um toast a
 * cada minuto por causa de um sinal de vida seria pior que o defeito.
 *
 * `ativo=false` (papel abaixo de agent, acompanhamento de suporte) não monta nada.
 */
export function useHeartbeat(ativo: boolean): void {
  useEffect(() => {
    if (!ativo) return;
    const bater = () => {
      void apiClient.post("/api/v1/attendants/heartbeat", {}).catch(() => undefined);
    };
    bater();
    const id = setInterval(bater, HEARTBEAT_INTERVALO_MS);
    return () => clearInterval(id);
  }, [ativo]);
}
