/**
 * O alcance de um token de API sobre departamentos (#67, T3.6): `api_tokens.department_scope`.
 * Empresa inteira só por escolha explícita; o padrão, no banco e aqui, é o restrito.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { AtorDeVisibilidade } from "@/lib/visibilidade/regra";

export type EscopoDeDepartamento = "organization" | "departments";

/**
 * O ator de visibilidade de um token, a partir da LINHA dele (T3.6, T2; `02-design.md` §2.1 e §2.2).
 *
 * **Falha FECHADA (RF-8).** Erro de leitura LANÇA, e valor de `department_scope` fora dos dois conhecidos também (o CHECK do banco
 * impede, e um valor ausente aqui seria "sem restrição" se virasse default). Um `catch` que devolva a empresa inteira por
 * conveniência é exatamente o defeito que este arquivo existe para não ter.
 *
 * O `db` chega por parâmetro e `organization_id` entra em toda consulta, resolvido do token já validado (nunca do corpo da
 * chamada). `departments` sem nenhum vínculo é a lista vazia: só a conversa sem setor, nunca a empresa inteira.
 */
export async function carregarAtorDoToken(
  db: SupabaseClient,
  i: { tokenId: string; organizationId: string; escopo: unknown },
): Promise<Extract<AtorDeVisibilidade, { tipo: "token" }>> {
  const base = { tipo: "token", tokenId: i.tokenId, organizationId: i.organizationId } as const;
  if (i.escopo === "organization") return { ...base, alcance: "organizacao" };
  if (i.escopo !== "departments") {
    throw new Error(`visibilidade: department_scope desconhecido no token (${String(i.escopo)})`);
  }
  const { data, error } = await db
    .from("api_token_departments")
    .select("department_id")
    .eq("organization_id", i.organizationId)
    .eq("api_token_id", i.tokenId);
  if (error) throw new Error(`visibilidade: leitura dos setores do token falhou: ${error.message}`);
  const setores = ((data ?? []) as Array<{ department_id: string }>).map((l) => l.department_id);
  return { ...base, alcance: { setores } };
}

/**
 * O agente de IA NATIVO (em processo) é processo de sistema, sem restrição (RF-7 da T3.6; grupo D da #67). Os dois montadores do
 * contexto em processo (`lib/ai/runtime/agent.ts` e `lib/agent-engine/edge/crm/mcp-tools.ts`) declaram ESTE ator, com o motivo
 * escrito: a isenção é visível na leitura, e não um default de quem esqueceu de declarar.
 */
export const ATOR_DO_RUNTIME_NATIVO: AtorDeVisibilidade = {
  tipo: "sistema",
  motivo: "agente de IA nativo: roda em processo, por evento, sem pessoa nem token HTTP (RF-7 da T3.6)",
};
