/**
 * Auditoria de quem lê a conversa de outro titular (#70, RF-5).
 *
 * Fica no SERVIDOR, na leitura do conteúdo: depender de o cliente avisar não seria controle. Cobre a
 * leitura pelo produto (rota de mensagens e MCP), não o Realtime nem o PostgREST direto (RNF-5).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { HandlerCtx } from "@/lib/api/handlers/types";
import { audit } from "@/lib/audit";
import { roleAtLeast } from "@/lib/auth/types";
import { gestorEmConversaDeOutro } from "@/lib/inbox/conversa-de-outro-titular";
import { logger } from "@/lib/logger";
import { armazemEmMemoria } from "@/lib/messaging/envio-unico";
import { armazemDeProducao } from "@/lib/messaging/envio-unico-armazem";

/** Uma linha por (organização, conversa, ator) a cada janela: a rota é chamada a cada página. */
export const JANELA_SPY_VIEW_MIN = 30;

/** Reserva do processo para quando o Redis falha: sem ela, cada página lida viraria uma linha. */
const reservaLocal = armazemEmMemoria();

/** Nunca lança: é chamada sem `await` e a leitura da conversa não depende dela (RNF-3). */
export async function registrarVisitaDoGestor(
  supabase: SupabaseClient,
  ctx: HandlerCtx,
  conversationId: string,
): Promise<void> {
  try {
    const ator = ctx.actor;
    // Agente de IA não é gestor olhando. Papel ausente nega, e quem não é gestor não custa consulta.
    if (ator.type !== "user" || !roleAtLeast(ator.role, "manager")) return;

    const { data, error } = await supabase
      .from("conversations")
      .select("assigned_to_user_id")
      .eq("id", conversationId)
      .eq("organization_id", ctx.organization_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const titular = (data as { assigned_to_user_id: string | null } | null)?.assigned_to_user_id;
    if (!gestorEmConversaDeOutro(ator.role, ator.id, titular)) return;

    const chave = `spy-view:${ctx.organization_id}:${conversationId}:${ator.id}`;
    const janela = JANELA_SPY_VIEW_MIN * 60;
    // Redis fora do ar não cala a auditoria: a primeira leitura da janela segue registrada.
    const primeira = await armazemDeProducao()
      .setNx(chave, "1", janela)
      .catch(() => reservaLocal.setNx(chave, "1", janela));
    if (!primeira) return;

    await audit({
      action: "conversation.spy_viewed",
      actorUserId: ator.api_token_id ? null : ator.id,
      actorApiTokenId: ator.api_token_id ?? null,
      organizationId: ctx.organization_id,
      resourceType: "conversation",
      resourceId: conversationId,
      metadata: { assigned_to_user_id: titular, role: ator.role },
      requestId: ctx.requestId,
    });
  } catch (err) {
    logger.warn("[inbox.spy_viewed] não registrada", {
      organization_id: ctx.organization_id,
      conversation_id: conversationId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
