/**
 * Empresas dos contatos (#171). Sempre com o client de SESSÃO: a RLS vale, inclusive a visibilidade
 * dos negócios (`fn_can_view_lead`). `organizationId` vem da sessão, nunca do corpo.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { ApiError } from "@/lib/api/types";
import { audit } from "@/lib/audit";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import type { Idioma } from "@/lib/i18n/idiomas";
import type { CompanyCreate, CompanyListQuery, CompanyPatch } from "@/lib/schemas/companies";

export interface CompanyCtx {
  organizationId: string;
  userId: string;
  requestId: string;
  idioma?: Idioma;
}

export interface Company {
  id: string;
  organization_id: string;
  name: string;
  legal_name: string | null;
  cnpj: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  notes: string | null;
  postal_code: string | null;
  street: string | null;
  street_number: string | null;
  address_complement: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  state_registration: string | null;
  municipal_registration: string | null;
  created_at: string;
  updated_at: string;
}

const COLS =
  "id, organization_id, name, legal_name, cnpj, phone, email, website, notes, postal_code, street, street_number, address_complement, district, city, state, state_registration, municipal_registration, created_at, updated_at";
/** Teto de contatos e de negócios na página da empresa. Acima dele a resposta traz `has_more_contacts` e `has_more_leads`. */
export const LIMITE_VINCULADOS = 200;

const msg = (ctx: CompanyCtx, texto: string) => traduzir(texto, ctx.idioma ?? "pt-BR");
/**
 * Erro do banco: a resposta é GENÉRICA e traduzida; o detalhe do Postgres vai só para o log (#197). Devolver o
 * `error.message` expunha nome de tabela, coluna e constraint.
 */
const interno = (ctx: CompanyCtx, detalhe: string) => {
  logger.error("[companies] erro do banco", { requestId: ctx.requestId, organizationId: ctx.organizationId, detalhe });
  return new ApiError(500, "internal_error", undefined, ctx.requestId, msg(ctx, "Erro interno. Tente de novo em instantes."));
};
const naoEncontrada = (ctx: CompanyCtx) =>
  new ApiError(404, "not_found", undefined, ctx.requestId, msg(ctx, "Empresa não encontrada."));

/** Valor entre aspas para o DSL do `.or()`: vírgula e parêntese do nome não viram filtro. */
const aspas = (v: string) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
/** `%` e `_` são curingas do LIKE. */
const literalLike = (v: string) => v.replace(/[\\%_]/g, (m) => `\\${m}`);

interface Cursor {
  name: string;
  id: string;
}
const encodeCursor = (c: Cursor) => Buffer.from(JSON.stringify(c), "utf8").toString("base64url");
function decodeCursor(raw: string): Cursor | null {
  try {
    const c = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Cursor;
    return typeof c.name === "string" && /^[0-9a-f-]{36}$/i.test(c.id) ? c : null;
  } catch {
    return null;
  }
}

/** Contatos vivos da empresa. O absorvido numa mesclagem fica na tabela, mas não conta. */
async function contarContatos(supabase: SupabaseClient, ctx: CompanyCtx, companyId: string): Promise<number> {
  const { count, error } = await supabase
    .from("contacts")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", ctx.organizationId)
    .eq("company_id", companyId)
    .is("is_merged_into", null);
  if (error) throw interno(ctx, error.message);
  return count ?? 0;
}

export async function listCompaniesHandler(supabase: SupabaseClient, ctx: CompanyCtx, q: CompanyListQuery) {
  let query = supabase
    .from("crm_companies")
    .select(COLS)
    .eq("organization_id", ctx.organizationId)
    .order("name", { ascending: true })
    .order("id", { ascending: true })
    .limit(q.limit + 1);

  if (q.search) {
    const termo = aspas(`%${literalLike(q.search)}%`);
    const partes = [`name.ilike.${termo}`, `legal_name.ilike.${termo}`];
    const documento = q.search.replace(/[.\/\-\s]/g, "").toUpperCase();
    if (/^[0-9A-Z]+$/.test(documento) && /[0-9]/.test(documento)) partes.push(`cnpj.ilike.%${documento}%`);
    query = query.or(partes.join(","));
  }
  if (q.cursor) {
    const c = decodeCursor(q.cursor);
    if (!c) throw new ApiError(400, "invalid_cursor", undefined, ctx.requestId, msg(ctx, "Cursor inválido."));
    query = query.or(`name.gt.${aspas(c.name)},and(name.eq.${aspas(c.name)},id.gt.${c.id})`);
  }

  const { data, error } = await query;
  if (error) throw interno(ctx, error.message);
  const linhas = (data ?? []) as Company[];
  const pagina = linhas.slice(0, q.limit);
  const ultima = pagina[pagina.length - 1];
  const hasMore = linhas.length > q.limit;

  return {
    companies: await Promise.all(
      pagina.map(async (c) => ({ ...c, contacts_count: await contarContatos(supabase, ctx, c.id) })),
    ),
    has_more: hasMore,
    cursor: hasMore && ultima ? encodeCursor({ name: ultima.name, id: ultima.id }) : null,
  };
}

async function buscar(supabase: SupabaseClient, ctx: CompanyCtx, id: string): Promise<Company> {
  const { data, error } = await supabase
    .from("crm_companies")
    .select(COLS)
    .eq("organization_id", ctx.organizationId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw interno(ctx, error.message);
  if (!data) throw naoEncontrada(ctx);
  return data as Company;
}

export async function getCompanyHandler(supabase: SupabaseClient, ctx: CompanyCtx, id: string) {
  const company = await buscar(supabase, ctx, id);

  const { data: contatos, error: erroContatos } = await supabase
    .from("contacts")
    .select("id, name, display_name, email, phone_number")
    .eq("organization_id", ctx.organizationId)
    .eq("company_id", id)
    .is("is_merged_into", null)
    .order("display_name", { ascending: true })
    .limit(LIMITE_VINCULADOS + 1);
  if (erroContatos) throw interno(ctx, erroContatos.message);
  const todosContatos = (contatos ?? []) as Array<{ id: string }>;
  const contacts = todosContatos.slice(0, LIMITE_VINCULADOS);

  let leads: unknown[] = [];
  let hasMoreLeads = false;
  if (contacts.length > 0) {
    const { data, error } = await supabase
      .from("crm_leads")
      .select("id, title, status, value_cents, currency, pipeline_id, stage_id, contact_id, created_at")
      .eq("organization_id", ctx.organizationId)
      .in("contact_id", contacts.map((c) => c.id))
      .order("created_at", { ascending: false })
      .limit(LIMITE_VINCULADOS + 1);
    if (error) throw interno(ctx, error.message);
    const todos = data ?? [];
    hasMoreLeads = todos.length > LIMITE_VINCULADOS;
    leads = todos.slice(0, LIMITE_VINCULADOS);
  }

  return {
    company,
    contacts,
    leads,
    contacts_count: await contarContatos(supabase, ctx, id),
    has_more_contacts: todosContatos.length > LIMITE_VINCULADOS,
    has_more_leads: hasMoreLeads,
  };
}

/** 23505 no índice de CNPJ: diz qual empresa já o usa. */
async function cnpjEmUso(supabase: SupabaseClient, ctx: CompanyCtx, cnpj: string): Promise<ApiError> {
  const { data } = await supabase
    .from("crm_companies")
    .select("id, name")
    .eq("organization_id", ctx.organizationId)
    .eq("cnpj", cnpj)
    .maybeSingle();
  const outra = data as { id: string; name: string } | null;
  return new ApiError(
    409,
    "company_cnpj_taken",
    outra ? { company_id: outra.id, company_name: outra.name } : undefined,
    ctx.requestId,
    outra
      ? `${msg(ctx, "Este CNPJ já é usado pela empresa")} "${outra.name}".`
      : msg(ctx, "Este CNPJ já está cadastrado."),
  );
}

export async function createCompanyHandler(
  supabase: SupabaseClient,
  ctx: CompanyCtx,
  input: CompanyCreate,
): Promise<Company> {
  const { data, error } = await supabase
    .from("crm_companies")
    .insert({ ...input, organization_id: ctx.organizationId, created_by_user_id: ctx.userId })
    .select(COLS)
    .single();
  if (error?.code === "23505" && input.cnpj) throw await cnpjEmUso(supabase, ctx, input.cnpj);
  if (error) throw interno(ctx, error.message);
  const company = data as Company;

  await audit({
    action: "company.created",
    actorUserId: ctx.userId,
    organizationId: ctx.organizationId,
    resourceType: "company",
    resourceId: company.id,
    requestId: ctx.requestId,
  });
  return company;
}

export async function patchCompanyHandler(
  supabase: SupabaseClient,
  ctx: CompanyCtx,
  id: string,
  input: CompanyPatch,
): Promise<Company> {
  const patch = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
  if (Object.keys(patch).length === 0) {
    throw new ApiError(400, "invalid_request", undefined, ctx.requestId, msg(ctx, "Nenhum campo para atualizar."));
  }
  const { data, error } = await supabase
    .from("crm_companies")
    .update(patch)
    .eq("organization_id", ctx.organizationId)
    .eq("id", id)
    .select(COLS)
    .maybeSingle();
  if (error?.code === "23505" && input.cnpj) throw await cnpjEmUso(supabase, ctx, input.cnpj);
  if (error) throw interno(ctx, error.message);
  if (!data) throw naoEncontrada(ctx);

  await audit({
    action: "company.updated",
    actorUserId: ctx.userId,
    organizationId: ctx.organizationId,
    resourceType: "company",
    resourceId: id,
    requestId: ctx.requestId,
    metadata: { fields: Object.keys(patch) },
  });
  return data as Company;
}

/** Contatos e negócios ficam: o banco só anula `company_id`. */
export async function deleteCompanyHandler(supabase: SupabaseClient, ctx: CompanyCtx, id: string): Promise<void> {
  await buscar(supabase, ctx, id);
  const vinculados = await contarContatos(supabase, ctx, id);

  const { data, error } = await supabase
    .from("crm_companies")
    .delete()
    .eq("organization_id", ctx.organizationId)
    .eq("id", id)
    .select("id");
  if (error) throw interno(ctx, error.message);
  if (!data || data.length === 0) throw naoEncontrada(ctx);

  await audit({
    action: "company.deleted",
    actorUserId: ctx.userId,
    organizationId: ctx.organizationId,
    resourceType: "company",
    resourceId: id,
    requestId: ctx.requestId,
    metadata: { contatos_desvinculados: vinculados },
  });
}
