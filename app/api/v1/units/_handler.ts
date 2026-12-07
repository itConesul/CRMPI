/**
 * Unidades (spec 263, PR1): o nível acima do departamento. Sempre com o client de SESSÃO: a RLS da `0259` vale
 * (escrever é do `admin`, ler é de membro) e este arquivo ainda filtra `organization_id` explicitamente, que vem da
 * sessão e nunca do corpo.
 *
 * Apagar nunca devolve departamento a "sem unidade" em silêncio: unidade com departamento responde
 * `409 unit_not_empty`, e quem muda a unidade do departamento é `PATCH /departments/{id}`, por um ato explícito.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { ApiError } from "@/lib/api/types";
import { audit } from "@/lib/audit";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";
import { logger } from "@/lib/logger";
import type { UnitCreate, UnitPatch } from "@/lib/schemas/units";

export interface UnitCtx {
  organizationId: string;
  userId: string;
  requestId: string;
  idioma?: Idioma;
}

export interface Unit {
  id: string;
  organization_id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

const COLS = "id, organization_id, name, created_at, updated_at";
/** Teto da lista. Acima dele a resposta diz que há mais (`has_more`), e não corta em silêncio. */
export const LIMITE_DA_LISTA = 500;

const msg = (ctx: UnitCtx, texto: string) => traduzir(texto, ctx.idioma ?? "pt-BR");
/** Erro do banco: resposta GENÉRICA e traduzida; o detalhe do Postgres vai só para o log estruturado. */
const interno = (ctx: UnitCtx, detalhe: string) => {
  logger.error("[units] erro do banco", { requestId: ctx.requestId, organizationId: ctx.organizationId, detalhe });
  return new ApiError(500, "internal_error", undefined, ctx.requestId, msg(ctx, "Erro interno. Tente de novo em instantes."));
};
const naoEncontrada = (ctx: UnitCtx) =>
  new ApiError(404, "not_found", undefined, ctx.requestId, msg(ctx, "Unidade não encontrada."));
const nomeEmUso = (ctx: UnitCtx) =>
  new ApiError(409, "unit_name_taken", undefined, ctx.requestId, msg(ctx, "Já existe uma unidade com este nome."));
const naoEstaVazia = (ctx: UnitCtx, departamentos: number) =>
  new ApiError(
    409,
    "unit_not_empty",
    { department_count: departamentos },
    ctx.requestId,
    msg(ctx, "A unidade tem departamentos. Tire os departamentos dela antes de apagá-la."),
  );

export async function listUnitsHandler(
  supabase: SupabaseClient,
  ctx: UnitCtx,
): Promise<{ units: Unit[]; has_more: boolean }> {
  const { data, error } = await supabase
    .from("organization_units")
    .select(COLS)
    .eq("organization_id", ctx.organizationId)
    .order("name", { ascending: true })
    .order("id", { ascending: true })
    .limit(LIMITE_DA_LISTA + 1);
  if (error) throw interno(ctx, error.message);
  const todas = (data ?? []) as Unit[];
  return { units: todas.slice(0, LIMITE_DA_LISTA), has_more: todas.length > LIMITE_DA_LISTA };
}

export async function createUnitHandler(supabase: SupabaseClient, ctx: UnitCtx, input: UnitCreate): Promise<Unit> {
  const { data, error } = await supabase
    .from("organization_units")
    .insert({ name: input.name, organization_id: ctx.organizationId })
    .select(COLS)
    .single();
  if (error?.code === "23505") throw nomeEmUso(ctx);
  if (error) throw interno(ctx, error.message);
  const unit = data as Unit;

  await audit({
    action: "unit.created",
    actorUserId: ctx.userId,
    organizationId: ctx.organizationId,
    resourceType: "organization_unit",
    resourceId: unit.id,
    requestId: ctx.requestId,
  });
  return unit;
}

export async function patchUnitHandler(
  supabase: SupabaseClient,
  ctx: UnitCtx,
  id: string,
  input: UnitPatch,
): Promise<Unit> {
  const { data, error } = await supabase
    .from("organization_units")
    .update({ name: input.name })
    .eq("organization_id", ctx.organizationId)
    .eq("id", id)
    .select(COLS)
    .maybeSingle();
  if (error?.code === "23505") throw nomeEmUso(ctx);
  if (error) throw interno(ctx, error.message);
  if (!data) throw naoEncontrada(ctx);

  await audit({
    action: "unit.updated",
    actorUserId: ctx.userId,
    organizationId: ctx.organizationId,
    resourceType: "organization_unit",
    resourceId: id,
    requestId: ctx.requestId,
    metadata: { fields: ["name"] },
  });
  return data as Unit;
}

async function contarDepartamentos(supabase: SupabaseClient, ctx: UnitCtx, id: string): Promise<number> {
  const { count, error } = await supabase
    .from("departments")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", ctx.organizationId)
    .eq("unit_id", id);
  if (error) throw interno(ctx, error.message);
  return count ?? 0;
}

/**
 * Apaga a unidade. Se houver departamento nela, nada é apagado e a resposta diz quantos. Um departamento pode
 * chegar entre a contagem e o `delete`: a FK (`no action`) recusa com 23503 e a resposta é a mesma.
 */
export async function deleteUnitHandler(supabase: SupabaseClient, ctx: UnitCtx, id: string): Promise<void> {
  const { data: existente, error: erroLeitura } = await supabase
    .from("organization_units")
    .select("id, name")
    .eq("organization_id", ctx.organizationId)
    .eq("id", id)
    .maybeSingle();
  if (erroLeitura) throw interno(ctx, erroLeitura.message);
  if (!existente) throw naoEncontrada(ctx);

  const departamentos = await contarDepartamentos(supabase, ctx, id);
  if (departamentos > 0) throw naoEstaVazia(ctx, departamentos);

  const { data, error } = await supabase
    .from("organization_units")
    .delete()
    .eq("organization_id", ctx.organizationId)
    .eq("id", id)
    .select("id, name");
  if (error?.code === "23503") throw naoEstaVazia(ctx, Math.max(1, await contarDepartamentos(supabase, ctx, id)));
  if (error) throw interno(ctx, error.message);
  if (!data || data.length === 0) throw naoEncontrada(ctx);

  await audit({
    action: "unit.deleted",
    actorUserId: ctx.userId,
    organizationId: ctx.organizationId,
    resourceType: "organization_unit",
    resourceId: id,
    requestId: ctx.requestId,
    metadata: { name: (data[0] as { name?: string }).name ?? (existente as { name: string }).name },
  });
}
