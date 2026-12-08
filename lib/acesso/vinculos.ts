/**
 * Vínculos N:N de acesso (spec 263, PR3): pessoa↔funil (`user_pipeline_access`) e gerente↔unidade (`manager_units`).
 *
 * Só GUARDA: quem passa a usar isto para decidir quem vê o quê é o PR4b, atrás do interruptor. A escrita é do `admin`
 * (Q-7) e a RLS repete a regra — o papel é conferido na rota E no banco. O client recebido é o de SESSÃO (nunca o admin):
 * a RLS é a segunda trava.
 *
 * `substituir` troca a lista INTEIRA de um lado da relação (como `setDepartmentMembersHandler`): inclui primeiro e tira
 * depois, para que uma falha na inclusão não deixe ninguém sem acesso; valida a lista ANTES de qualquer escrita; só audita
 * quando algo mudou.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { audit } from "@/lib/audit";
import type { AuditAction } from "@/lib/audit/actions";
import { ApiError } from "@/lib/api/types";
import { logger } from "@/lib/logger";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";

export interface VinculoCtx {
  organizationId: string;
  userId: string;
  requestId: string;
  idioma?: Idioma;
}

export interface Resultado {
  ids: string[];
  added: number;
  removed: number;
}

interface Plano {
  tabela: "user_pipeline_access" | "manager_units";
  /** O lado que a rota nomeia (o funil, a pessoa). */
  fixa: { col: "pipeline_id" | "user_id"; val: string };
  /** O lado que a lista substitui. */
  lista: { col: "user_id" | "pipeline_id" | "unit_id"; ids: string[] };
  /** Devolve `false` se o lado fixo não existe nesta organização. */
  fixoExiste: () => Promise<boolean>;
  /** Devolve os ids da lista que NÃO são válidos nesta organização. */
  invalidos: () => Promise<string[]>;
  naoEncontrado: string;
  listaInvalida: string;
  action: AuditAction;
  resourceType: string;
  recursoId: string;
}

/** Nome de tabela sempre LITERAL no `.from(...)`: a varredura de visibilidade não aceita tabela em variável. */
const tabelaVinculo = (db: SupabaseClient, nome: "user_pipeline_access" | "manager_units") =>
  nome === "manager_units" ? db.from("manager_units") : db.from("user_pipeline_access");
const tabelaEntidade = (db: SupabaseClient, nome: "crm_pipelines" | "organization_units") =>
  nome === "crm_pipelines" ? db.from("crm_pipelines") : db.from("organization_units");

const msg = (ctx: VinculoCtx, t: string) => traduzir(t, ctx.idioma ?? "pt-BR");

function interno(ctx: VinculoCtx, detalhe: string): ApiError {
  logger.error("[acesso] erro do banco", { requestId: ctx.requestId, organizationId: ctx.organizationId, detalhe });
  return new ApiError(500, "internal_error", undefined, ctx.requestId, msg(ctx, "Erro interno. Tente de novo em instantes."));
}

async function substituir(supabase: SupabaseClient, ctx: VinculoCtx, p: Plano): Promise<Resultado> {
  if (!(await p.fixoExiste())) throw new ApiError(404, "not_found", undefined, ctx.requestId, msg(ctx, p.naoEncontrado));
  const ids = [...new Set(p.lista.ids)];
  const ruins = await p.invalidos();
  if (ruins.length > 0) {
    throw new ApiError(422, "validation_failed", { ids: ruins }, ctx.requestId, msg(ctx, p.listaInvalida));
  }

  const { data: atuaisRows, error: eLer } = await tabelaVinculo(supabase, p.tabela)
    .select(p.lista.col)
    .eq("organization_id", ctx.organizationId)
    .eq(p.fixa.col, p.fixa.val);
  if (eLer) throw interno(ctx, eLer.message);
  const atuais = ((atuaisRows ?? []) as unknown as Array<Record<string, string>>).map((r) => r[p.lista.col]!);
  const entram = ids.filter((i) => !atuais.includes(i));
  const saem = atuais.filter((i) => !ids.includes(i));

  if (entram.length > 0) {
    const { error } = await tabelaVinculo(supabase, p.tabela).insert(
      entram.map((i) => ({
        organization_id: ctx.organizationId,
        [p.fixa.col]: p.fixa.val,
        [p.lista.col]: i,
        granted_by: ctx.userId,
      })),
    );
    // Sem permissão (RLS) ou FK: a mensagem do Postgres não vai ao cliente.
    if (error) throw interno(ctx, error.message);
  }
  if (saem.length > 0) {
    const { error } = await tabelaVinculo(supabase, p.tabela)
      .delete()
      .eq("organization_id", ctx.organizationId)
      .eq(p.fixa.col, p.fixa.val)
      .in(p.lista.col, saem);
    if (error) throw interno(ctx, error.message);
  }

  if (entram.length > 0 || saem.length > 0) {
    await audit({
      action: p.action,
      actorUserId: ctx.userId,
      organizationId: ctx.organizationId,
      resourceType: p.resourceType,
      resourceId: p.recursoId,
      requestId: ctx.requestId,
      metadata: { added_ids: entram, removed_ids: saem },
    });
  }
  return { ids, added: entram.length, removed: saem.length };
}

async function existeNaOrg(
  supabase: SupabaseClient,
  ctx: VinculoCtx,
  tabela: "crm_pipelines" | "organization_units",
  id: string,
): Promise<boolean> {
  const { data, error } = await tabelaEntidade(supabase, tabela).select("id").eq("organization_id", ctx.organizationId).eq("id", id).maybeSingle();
  if (error) throw interno(ctx, error.message);
  return !!data;
}

async function foraDaOrg(
  supabase: SupabaseClient,
  ctx: VinculoCtx,
  tabela: "crm_pipelines" | "organization_units",
  ids: string[],
): Promise<string[]> {
  if (ids.length === 0) return [];
  const { data, error } = await tabelaEntidade(supabase, tabela).select("id").eq("organization_id", ctx.organizationId).in("id", ids);
  if (error) throw interno(ctx, error.message);
  const ok = new Set(((data ?? []) as Array<{ id: string }>).map((r) => r.id));
  return ids.filter((i) => !ok.has(i));
}

async function membrosAtivosEntre(supabase: SupabaseClient, ctx: VinculoCtx, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { data, error } = await supabase
    .from("user_organizations")
    .select("user_id")
    .eq("organization_id", ctx.organizationId)
    .is("revoked_at", null)
    .in("user_id", ids);
  if (error) throw interno(ctx, error.message);
  return new Set(((data ?? []) as Array<{ user_id: string }>).map((m) => m.user_id));
}

/** Quem vê este funil (lado do funil). */
export async function setPipelineAccess(supabase: SupabaseClient, ctx: VinculoCtx, pipelineId: string, userIds: string[]): Promise<Resultado> {
  return substituir(supabase, ctx, {
    tabela: "user_pipeline_access",
    fixa: { col: "pipeline_id", val: pipelineId },
    lista: { col: "user_id", ids: userIds },
    fixoExiste: () => existeNaOrg(supabase, ctx, "crm_pipelines", pipelineId),
    invalidos: async () => {
      const ativos = await membrosAtivosEntre(supabase, ctx, userIds);
      return userIds.filter((u) => !ativos.has(u));
    },
    naoEncontrado: "Funil não encontrado.",
    listaInvalida: "Há pessoas que não fazem parte da equipe.",
    action: "pipeline.access_changed",
    resourceType: "pipeline",
    recursoId: pipelineId,
  });
}

/** Quais funis esta pessoa vê (lado da pessoa). */
export async function setUserPipelines(supabase: SupabaseClient, ctx: VinculoCtx, userId: string, pipelineIds: string[]): Promise<Resultado> {
  return substituir(supabase, ctx, {
    tabela: "user_pipeline_access",
    fixa: { col: "user_id", val: userId },
    lista: { col: "pipeline_id", ids: pipelineIds },
    fixoExiste: async () => (await membrosAtivosEntre(supabase, ctx, [userId])).has(userId),
    invalidos: () => foraDaOrg(supabase, ctx, "crm_pipelines", pipelineIds),
    naoEncontrado: "Pessoa não encontrada.",
    listaInvalida: "Há funis que não existem nesta organização.",
    action: "team.pipelines_changed",
    resourceType: "user",
    recursoId: userId,
  });
}

/** Quais unidades este gerente gerencia. */
export async function setManagerUnits(supabase: SupabaseClient, ctx: VinculoCtx, userId: string, unitIds: string[]): Promise<Resultado> {
  return substituir(supabase, ctx, {
    tabela: "manager_units",
    fixa: { col: "user_id", val: userId },
    lista: { col: "unit_id", ids: unitIds },
    fixoExiste: async () => (await membrosAtivosEntre(supabase, ctx, [userId])).has(userId),
    invalidos: () => foraDaOrg(supabase, ctx, "organization_units", unitIds),
    naoEncontrado: "Pessoa não encontrada.",
    listaInvalida: "Há unidades que não existem nesta organização.",
    action: "team.units_changed",
    resourceType: "user",
    recursoId: userId,
  });
}

/** Lê o conjunto atual de um lado da relação (manager+, pela RLS). */
export async function lerVinculos(
  supabase: SupabaseClient,
  ctx: VinculoCtx,
  tabela: "user_pipeline_access" | "manager_units",
  fixa: { col: "pipeline_id" | "user_id"; val: string },
  listaCol: "user_id" | "pipeline_id" | "unit_id",
): Promise<string[]> {
  const { data, error } = await tabelaVinculo(supabase, tabela)
    .select(listaCol)
    .eq("organization_id", ctx.organizationId)
    .eq(fixa.col, fixa.val);
  if (error) throw interno(ctx, error.message);
  return ((data ?? []) as unknown as Array<Record<string, string>>).map((r) => r[listaCol]!);
}

/** Liga o funil a um departamento (ou `null`). Só admin; a FK composta recusa departamento de outra organização. */
export async function setPipelineDepartment(
  supabase: SupabaseClient,
  ctx: VinculoCtx,
  pipelineId: string,
  departmentId: string | null,
): Promise<{ department_id: string | null }> {
  const { data: antes, error: eLer } = await supabase
    .from("crm_pipelines")
    .select("department_id")
    .eq("organization_id", ctx.organizationId)
    .eq("id", pipelineId)
    .maybeSingle();
  if (eLer) throw interno(ctx, eLer.message);
  if (!antes) throw new ApiError(404, "not_found", undefined, ctx.requestId, msg(ctx, "Funil não encontrado."));

  const { data, error } = await supabase
    .from("crm_pipelines")
    .update({ department_id: departmentId })
    .eq("organization_id", ctx.organizationId)
    .eq("id", pipelineId)
    .select("department_id")
    .maybeSingle();
  if (error?.code === "23503") {
    // A FK `channel_sessions_entry_pipeline_fk` também recusa trocar o departamento de um funil que é a ENTRADA de um número
    // (o funil de entrada tem de ser do departamento do número). Dizer "Departamento não encontrado" aí manda a pessoa
    // procurar o erro no lugar errado: responde 409 e diz QUAL número usa o funil, como no arquivamento (revisão do #274).
    const { data: numeros } = await supabase
      .from("channel_sessions")
      .select("display_name, phone_number")
      .eq("organization_id", ctx.organizationId)
      .eq("entry_pipeline_id", pipelineId)
      .is("archived_at", null);
    const nomes = ((numeros ?? []) as Array<{ display_name: string | null; phone_number: string | null }>).map(
      (n) => n.display_name ?? n.phone_number ?? "número",
    );
    if (nomes.length > 0) {
      throw new ApiError(
        409,
        "pipeline_is_entry_of_channel",
        { numeros: nomes },
        ctx.requestId,
        msg(ctx, "Este funil é a entrada de um número de WhatsApp. Troque o funil de entrada do número antes de mudar o departamento do funil."),
      );
    }
    throw new ApiError(422, "validation_failed", undefined, ctx.requestId, msg(ctx, "Departamento não encontrado."));
  }
  if (error) throw interno(ctx, error.message);
  if (!data) throw new ApiError(404, "not_found", undefined, ctx.requestId, msg(ctx, "Funil não encontrado."));

  await audit({
    action: "pipeline.department_changed",
    actorUserId: ctx.userId,
    organizationId: ctx.organizationId,
    resourceType: "pipeline",
    resourceId: pipelineId,
    requestId: ctx.requestId,
    metadata: { before: (antes as { department_id: string | null }).department_id, after: departmentId },
  });
  return { department_id: (data as { department_id: string | null }).department_id };
}
