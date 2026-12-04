/**
 * O ALCANCE do token sobre os RETORNOS (follow-ups), no MCP (#67, T3.6, T4).
 *
 * O retorno é uma linha de `cron_jobs` (`kind='at'`, `job_kind='followup_turn'`) e NÃO tem FK para a conversa: a conversa vai
 * dentro do JSON, em `payload.conversation_id`, gravada na criação pela fronteira de atendimento. Por isso o PostgREST não tem
 * o que embutir, e a visibilidade do retorno é a da conversa que o `payload` aponta:
 *  - retorno SEM `conversation_id` (criado à mão, ou anterior à fronteira) vale como "sem setor" e o token restrito o vê (Q-5);
 *  - retorno cuja conversa não existe mais NÃO é visível: "não sei" nunca vira "pode ver".
 *
 * Duas guardas, as duas só lêem (sem efeito) e só consultam quando a regra restringe:
 *  - `retornoNoAlcance`: o retorno é deste token? (cancelar, e não ecoar o retorno vivo na recusa de duplicar);
 *  - `atendimentoDoContatoNoAlcance`: a conversa que `fn_service_begin` ESCOLHERIA para este contato é deste token? Agendar um
 *    retorno GRAVA nela (reabre conversa encerrada, avança a revisão do atendimento, ou cria uma), então a guarda vem ANTES.
 */
import { podeVerConversa } from "@/lib/visibilidade/regra";

import type { McpContext } from "./types";
import { carregarVisao } from "./visibilidade-das-ferramentas";

function texto(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

export async function retornoNoAlcance(ctx: McpContext, retornoId: string): Promise<boolean> {
  const visao = await carregarVisao(ctx);
  if (visao.regra.tipo === "tudo") return true;

  const { data: retorno, error } = await ctx.supabase
    .from("cron_jobs")
    .select("id, payload")
    .eq("organization_id", ctx.organizationId)
    .eq("kind", "at")
    .eq("job_kind", "followup_turn")
    .eq("id", retornoId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!retorno) return false;

  const conversationId = texto((retorno.payload as Record<string, unknown> | null)?.conversation_id);
  if (conversationId === null) return true;

  const { data, error: conversaErr } = await ctx.supabase
    .from("conversations")
    .select("id, assigned_to_user_id, department_id")
    .eq("organization_id", ctx.organizationId)
    .eq("id", conversationId)
    .maybeSingle();
  if (conversaErr) throw new Error(conversaErr.message);
  if (!data) return false;
  // O predicado é chamado AQUI, sobre o que a leitura devolveu (a conferência que a varredura de visibilidade reconhece).
  return podeVerConversa(ctx.visibilidade, visao.organizacao, {
    assignedToUserId: data.assigned_to_user_id,
    departmentId: data.department_id,
  });
}

export async function atendimentoDoContatoNoAlcance(ctx: McpContext, contactId: string): Promise<boolean> {
  const visao = await carregarVisao(ctx);
  if (visao.regra.tipo === "tudo") return true;

  // A MESMA escolha de `fn_service_begin` (sem canal pedido): a conversa não-grupo mais recente do contato.
  const { data, error } = await ctx.supabase
    .from("conversations")
    .select("id, assigned_to_user_id, department_id")
    .eq("organization_id", ctx.organizationId)
    .eq("contact_id", contactId)
    .eq("is_group", false)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  // Sem conversa nenhuma, o atendimento CRIA uma, e ela nasce sem setor: o token a alcança.
  if (!data) return true;
  return podeVerConversa(ctx.visibilidade, visao.organizacao, {
    assignedToUserId: data.assigned_to_user_id,
    departmentId: data.department_id,
  });
}
