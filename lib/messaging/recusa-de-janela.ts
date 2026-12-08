/**
 * A recusa de envio por janela de 24 h fechada (#71, RF-05 e RF-06; regra de negócio W-04).
 *
 * Quem recusa é o handler de envio. Quem envia sem pessoa na tela (automação, follow-up, IA) reconhece a recusa aqui,
 * não repete — repetir não reabre a janela (`docs/doctrine/restricao-de-canal.md`, invariante 2) — e abre aviso.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { ApiError } from "@/lib/api/types";
import { avisarEnvioQueFalhou } from "@/lib/automation/desfecho-do-envio";
import { logger } from "@/lib/logger";

export const CODIGO_FORA_DA_JANELA = "outside_messaging_window";
export const FRASE_FORA_DA_JANELA = "A janela de 24h está fechada: só um modelo aprovado sai daqui.";

export function ehRecusaDeJanela(erro: unknown): boolean {
  return erro instanceof ApiError && erro.code === CODIGO_FORA_DA_JANELA;
}

/** O aviso na Central. Nunca lança: avisar não pode derrubar quem tentou enviar. */
export async function avisarRecusaDeJanela(
  admin: SupabaseClient,
  entrada: { organizationId: string; conversationId: string; origem: string },
): Promise<void> {
  try {
    await avisarEnvioQueFalhou(admin, {
      organizationId: entrada.organizationId,
      ruleName: entrada.origem,
      conversationId: entrada.conversationId,
      motivo: FRASE_FORA_DA_JANELA,
    });
  } catch (erro) {
    logger.error("[janela] aviso da recusa não entrou na Central", {
      organization_id: entrada.organizationId,
      conversation_id: entrada.conversationId,
      error: erro instanceof Error ? erro.message : String(erro),
    });
  }
}
