/**
 * LEITURA do que a regra de visibilidade (`regra.ts`) precisa: o contexto da organização e o ator.
 *
 * **Falha FECHADA.** Ao contrário de `lib/expediente/carregar.ts` (que falha aberta de propósito: um erro
 * de banco não pode virar "ninguém atende"), aqui um erro de banco não pode virar "todos veem tudo".
 * Qualquer leitura que falhe LANÇA, e a rota responde erro. Um `catch` que devolva ator `sistema` por
 * conveniência é exatamente o defeito que a varredura (`tests/unit/visibilidade-varredura.test.ts`) existe
 * para pegar (spec T3.4, §2.6).
 *
 * O `db` chega por PARÂMETRO e este módulo NÃO importa client admin (RNF-2): quem chama decide com que
 * credencial ler, e a varredura confere o chamador. As três tabelas lidas (`organizations`,
 * `user_organizations`, `department_members`) carregam `organization_id` em toda consulta, resolvido de
 * fonte confiável pelo chamador (`requireRole`), nunca do body.
 *
 * `carregarAtores` existe para o push (N destinatários por evento): UMA consulta por tabela, nunca uma por
 * destinatário (RNF-1).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Role } from "@/lib/auth/types";

import type { AtorDeVisibilidade, ContextoDaOrganizacao, ModoDeVisibilidade } from "./regra";

/** Tipo do client aceito: o do supabase-js, qualquer credencial. */
export type SupabaseClientLike = SupabaseClient;

const MODO_PADRAO: ModoDeVisibilidade = "own_and_unassigned";

/**
 * Espelha o `case` do SQL: `all` e `own_and_unassigned` são os dois valores com ramo próprio; QUALQUER
 * outro valor cai no `else false`, que é o ramo de `own`. Valor desconhecido NEGA, nunca libera.
 */
function lerModo(bruto: unknown): ModoDeVisibilidade {
  if (bruto === undefined || bruto === null) return MODO_PADRAO;
  if (bruto === "all") return "all";
  if (bruto === "own_and_unassigned") return "own_and_unassigned";
  return "own";
}

/** Só o booleano `true` liga o setor: 'true', 1 e objetos não ligam (Q-3 da T3.4: ausente = desligado). */
export function lerSetorLigado(settings: Record<string, unknown> | null): boolean {
  const iso = settings?.department_isolation;
  if (iso === null || typeof iso !== "object") return false;
  return (iso as { enabled?: unknown }).enabled === true;
}

export async function carregarContexto(db: SupabaseClientLike, organizationId: string): Promise<ContextoDaOrganizacao> {
  const { data, error } = await db.from("organizations").select("settings").eq("id", organizationId).maybeSingle();
  if (error) throw new Error(`visibilidade: leitura do contexto da organização falhou: ${error.message}`);
  // Linha ausente SEM erro é o que a RLS devolve quando esconde a linha, ou um id errado. Não é um estado
  // normal e não vira default: um default aqui seria "sem restrição".
  if (data === null) throw new Error("visibilidade: organização não encontrada ao carregar o contexto");
  const settings = (data as { settings?: Record<string, unknown> | null }).settings ?? null;
  return { modo: lerModo(settings?.visibility_mode), setorLigado: lerSetorLigado(settings) };
}

export async function carregarAtor(
  db: SupabaseClientLike,
  i: { organizationId: string; userId: string; papel: Role },
): Promise<AtorDeVisibilidade> {
  // `papel` vem de `requireRole` (já efetivo). Tipado como obrigatório; em tempo de execução recusa o ausente
  // em vez de tratá-lo como "sem restrição".
  if (!i.papel) throw new Error("visibilidade: papel ausente ao carregar o ator");
  const { data, error } = await db
    .from("department_members")
    .select("department_id")
    .eq("organization_id", i.organizationId)
    .eq("user_id", i.userId);
  if (error) throw new Error(`visibilidade: leitura dos setores do ator falhou: ${error.message}`);
  const setores = ((data ?? []) as Array<{ department_id: string }>).map((l) => l.department_id);
  return { tipo: "usuario", userId: i.userId, organizationId: i.organizationId, papel: i.papel, setores };
}

/**
 * O ator de cada `userId`, em LOTE. O papel vem de `user_organizations` (só membros ATIVOS:
 * `revoked_at is null`, o mesmo filtro de `fn_user_role_in_org`); quem não tem vínculo ativo entra com
 * `papel: null`, e portanto NÃO vê nada. A entrada nunca some em silêncio: toda id pedida está no mapa.
 */
export async function carregarAtores(
  db: SupabaseClientLike,
  organizationId: string,
  userIds: readonly string[],
): Promise<Map<string, AtorDeVisibilidade>> {
  const ids = [...new Set(userIds)];
  const mapa = new Map<string, AtorDeVisibilidade>();
  if (ids.length === 0) return mapa;

  const [membros, vinculos] = await Promise.all([
    db
      .from("user_organizations")
      .select("user_id, role")
      .eq("organization_id", organizationId)
      .in("user_id", ids)
      .is("revoked_at", null),
    db
      .from("department_members")
      .select("user_id, department_id")
      .eq("organization_id", organizationId)
      .in("user_id", ids),
  ]);
  if (membros.error) throw new Error(`visibilidade: leitura dos papéis falhou: ${membros.error.message}`);
  if (vinculos.error) throw new Error(`visibilidade: leitura dos setores falhou: ${vinculos.error.message}`);

  const papelDe = new Map<string, Role>();
  for (const m of (membros.data ?? []) as Array<{ user_id: string; role: Role }>) papelDe.set(m.user_id, m.role);
  const setoresDe = new Map<string, string[]>();
  for (const v of (vinculos.data ?? []) as Array<{ user_id: string; department_id: string }>) {
    const lista = setoresDe.get(v.user_id) ?? [];
    lista.push(v.department_id);
    setoresDe.set(v.user_id, lista);
  }

  for (const userId of ids) {
    mapa.set(userId, {
      tipo: "usuario",
      userId,
      organizationId,
      papel: papelDe.get(userId) ?? null,
      setores: setoresDe.get(userId) ?? [],
    });
  }
  return mapa;
}
