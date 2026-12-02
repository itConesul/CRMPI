/**
 * Departamentos (PRD-01 / #67, T5a). Sempre com o client de SESSÃO: a RLS da `0239` vale (escrever é do `admin`,
 * ler é de membro) e este arquivo ainda filtra `organization_id` explicitamente, que vem da sessão e nunca do corpo.
 *
 * Apagar nunca devolve conversa a "sem setor" em silêncio (N1, RF-13): setor com conversa responde
 * `409 department_not_empty`, e quem reatribui é a rota `reassign` (T5c), por um ato explícito.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { ApiError } from "@/lib/api/types";
import { audit } from "@/lib/audit";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";
import type { Idioma } from "@/lib/i18n/idiomas";
import type { DepartmentCreate, DepartmentPatch, DepartmentReassign } from "@/lib/schemas/departments";

export interface DepartmentCtx {
  organizationId: string;
  userId: string;
  requestId: string;
  idioma?: Idioma;
}

export interface Department {
  id: string;
  organization_id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

const COLS = "id, organization_id, name, created_at, updated_at";
/** Teto da lista. Acima dele a resposta diz que há mais (`has_more`), e não corta em silêncio. */
export const LIMITE_DA_LISTA = 500;

const msg = (ctx: DepartmentCtx, texto: string) => traduzir(texto, ctx.idioma ?? "pt-BR");
/**
 * Erro do banco: a resposta é GENÉRICA e traduzida; o detalhe do Postgres vai só para o log estruturado. Devolver o
 * `error.message` ao cliente expunha nome de tabela, coluna e constraint (negação de RLS, constraint inesperada).
 */
const interno = (ctx: DepartmentCtx, detalhe: string) => {
  logger.error("[departments] erro do banco", { requestId: ctx.requestId, organizationId: ctx.organizationId, detalhe });
  return new ApiError(500, "internal_error", undefined, ctx.requestId, msg(ctx, "Erro interno. Tente de novo em instantes."));
};
const naoEncontrado = (ctx: DepartmentCtx) =>
  new ApiError(404, "not_found", undefined, ctx.requestId, msg(ctx, "Setor não encontrado."));
const nomeEmUso = (ctx: DepartmentCtx) =>
  new ApiError(409, "department_name_taken", undefined, ctx.requestId, msg(ctx, "Já existe um setor com este nome."));
const naoEstaVazio = (ctx: DepartmentCtx, conversas: number) =>
  new ApiError(
    409,
    "department_not_empty",
    { conversation_count: conversas },
    ctx.requestId,
    msg(ctx, "O setor tem conversas. Reatribua as conversas antes de apagá-lo."),
  );

export async function listDepartmentsHandler(
  supabase: SupabaseClient,
  ctx: DepartmentCtx,
): Promise<{ departments: Department[]; has_more: boolean }> {
  const { data, error } = await supabase
    .from("departments")
    .select(COLS)
    .eq("organization_id", ctx.organizationId)
    .order("name", { ascending: true })
    .order("id", { ascending: true })
    .limit(LIMITE_DA_LISTA + 1);
  if (error) throw interno(ctx, error.message);
  const todos = (data ?? []) as Department[];
  return { departments: todos.slice(0, LIMITE_DA_LISTA), has_more: todos.length > LIMITE_DA_LISTA };
}

export async function createDepartmentHandler(
  supabase: SupabaseClient,
  ctx: DepartmentCtx,
  input: DepartmentCreate,
): Promise<Department> {
  const { data, error } = await supabase
    .from("departments")
    .insert({ name: input.name, organization_id: ctx.organizationId })
    .select(COLS)
    .single();
  if (error?.code === "23505") throw nomeEmUso(ctx);
  if (error) throw interno(ctx, error.message);
  const department = data as Department;

  await audit({
    action: "department.created",
    actorUserId: ctx.userId,
    organizationId: ctx.organizationId,
    resourceType: "department",
    resourceId: department.id,
    requestId: ctx.requestId,
  });
  return department;
}

export async function patchDepartmentHandler(
  supabase: SupabaseClient,
  ctx: DepartmentCtx,
  id: string,
  input: DepartmentPatch,
): Promise<Department> {
  const { data, error } = await supabase
    .from("departments")
    .update({ name: input.name })
    .eq("organization_id", ctx.organizationId)
    .eq("id", id)
    .select(COLS)
    .maybeSingle();
  if (error?.code === "23505") throw nomeEmUso(ctx);
  if (error) throw interno(ctx, error.message);
  if (!data) throw naoEncontrado(ctx);

  await audit({
    action: "department.updated",
    actorUserId: ctx.userId,
    organizationId: ctx.organizationId,
    resourceType: "department",
    resourceId: id,
    requestId: ctx.requestId,
    metadata: { fields: ["name"] },
  });
  return data as Department;
}

/**
 * Quantas conversas o setor tem. `conversations` é tabela protegida pela varredura de visibilidade
 * (`tests/unit/visibilidade-varredura.test.ts`), que só aceita leitura com o client de SESSÃO criado no próprio
 * arquivo, e não um recebido por parâmetro. O papel aqui é `admin`, que a RLS deixa ver todas as conversas da organização.
 */
async function contarConversasDoSetor(ctx: DepartmentCtx, id: string): Promise<number> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("conversations")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", ctx.organizationId)
    .eq("department_id", id);
  if (error) throw interno(ctx, error.message);
  return count ?? 0;
}

async function contarVinculosDoSetor(supabase: SupabaseClient, ctx: DepartmentCtx, id: string): Promise<number> {
  const { count, error } = await supabase
    .from("department_members")
    .select("user_id", { count: "exact", head: true })
    .eq("organization_id", ctx.organizationId)
    .eq("department_id", id);
  if (error) throw interno(ctx, error.message);
  return count ?? 0;
}

/**
 * Move TODAS as conversas do setor para outro setor da mesma organização, ou para "sem setor". É o ato explícito que
 * N1 e RF-13 exigem antes de apagar um setor com conversas: nada aqui acontece em silêncio.
 * Um `update` só, com a contagem pedida ao banco (`count: "exact"`), e o audit só depois de o banco confirmar.
 * `conversations` é lida e escrita com o client de sessão criado neste arquivo (ver `contarConversasDoSetor`).
 */
export async function reassignDepartmentHandler(
  supabase: SupabaseClient,
  ctx: DepartmentCtx,
  id: string,
  input: DepartmentReassign,
): Promise<{ moved: number; to_department_id: string | null }> {
  const { data: origem, error: erroOrigem } = await supabase
    .from("departments")
    .select("id")
    .eq("organization_id", ctx.organizationId)
    .eq("id", id)
    .maybeSingle();
  if (erroOrigem) throw interno(ctx, erroOrigem.message);
  if (!origem) throw naoEncontrado(ctx);

  const destino = input.to_department_id ?? null;
  if (destino !== null) {
    if (destino === id) {
      throw new ApiError(422, "validation_failed", undefined, ctx.requestId, msg(ctx, "O setor de destino é o próprio setor."));
    }
    const { data: existe, error: erroDestino } = await supabase
      .from("departments")
      .select("id")
      .eq("organization_id", ctx.organizationId)
      .eq("id", destino)
      .maybeSingle();
    if (erroDestino) throw interno(ctx, erroDestino.message);
    if (!existe) {
      throw new ApiError(422, "validation_failed", undefined, ctx.requestId, msg(ctx, "Setor de destino não encontrado."));
    }
  }

  const conversas = await createClient();
  const { count, error } = await conversas
    .from("conversations")
    .update({ department_id: destino }, { count: "exact" })
    .eq("organization_id", ctx.organizationId)
    .eq("department_id", id);
  if (error) throw interno(ctx, error.message);
  const movidas = count ?? 0;

  await audit({
    action: "department.conversations_reassigned",
    actorUserId: ctx.userId,
    organizationId: ctx.organizationId,
    resourceType: "department",
    resourceId: id,
    requestId: ctx.requestId,
    metadata: { from_department_id: id, to_department_id: destino, conversations: movidas },
  });
  return { moved: movidas, to_department_id: destino };
}

/**
 * Apaga o setor. Os vínculos de operador saem junto (a FK de `department_members` é `on delete cascade`);
 * as conversas NÃO: se houver alguma, nada é apagado e a resposta diz quantas.
 */
export async function deleteDepartmentHandler(supabase: SupabaseClient, ctx: DepartmentCtx, id: string): Promise<void> {
  const { data: existente, error: erroLeitura } = await supabase
    .from("departments")
    .select("id, name")
    .eq("organization_id", ctx.organizationId)
    .eq("id", id)
    .maybeSingle();
  if (erroLeitura) throw interno(ctx, erroLeitura.message);
  if (!existente) throw naoEncontrado(ctx);

  const conversas = await contarConversasDoSetor(ctx, id);
  if (conversas > 0) throw naoEstaVazio(ctx, conversas);
  const membros = await contarVinculosDoSetor(supabase, ctx, id);

  const apagarAgora = () =>
    supabase.from("departments").delete().eq("organization_id", ctx.organizationId).eq("id", id).select("id, name");
  let { data, error } = await apagarAgora();
  // Uma conversa pode chegar entre a contagem e o `delete`: a FK (`no action`) recusa. Só a FK das CONVERSAS vira
  // `department_not_empty`; outra 23503 é erro nosso.
  if (error?.code === "23503" && error.message.includes("conversations_department_fk")) {
    const agora = await contarConversasDoSetor(ctx, id);
    if (agora > 0) throw naoEstaVazio(ctx, agora);
    // A conversa saiu (ou foi movida) entre a recusa e a recontagem: tenta apagar de novo, uma vez. `conversation_count: 0`
    // nunca vai ao cliente.
    ({ data, error } = await apagarAgora());
    if (error?.code === "23503") throw interno(ctx, `a FK recusou o delete com 0 conversas: ${error.message}`);
  }
  if (error) throw interno(ctx, error.message);
  if (!data || data.length === 0) throw naoEncontrado(ctx);

  await audit({
    action: "department.deleted",
    actorUserId: ctx.userId,
    organizationId: ctx.organizationId,
    resourceType: "department",
    resourceId: id,
    requestId: ctx.requestId,
    // O nome vem do que o próprio `delete` devolveu; os vínculos de operador saem em cascata e o banco não os devolve, então
    // a contagem é a de ANTES (um vínculo criado no meio fica de fora).
    metadata: { name: (data[0] as { name?: string } | undefined)?.name ?? (existente as { name: string }).name, membros_desvinculados: membros },
  });
}
