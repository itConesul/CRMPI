import type { SupabaseClient } from "@supabase/supabase-js";

import { ApiError } from "@/lib/api/types";
import { canonicalPhoneBR } from "@/lib/channels/phone-variants";
import { resolverEmpresa, normalizeCnpj } from "@/lib/companies/resolver-empresa";
import { prepararCpfParaGravar } from "@/lib/contacts/cpf";
import { resolverIdentidade, ordemDeIdentidade } from "@/lib/contacts/resolver-identidade";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";
import { ROLE_RANK, type Role } from "@/lib/auth/types";
import type { CreateLeadInput } from "@/lib/schemas";

/**
 * Cadastro COMPOSTO do negócio (spec negocio-como-centro, T2b): pessoa e empresa (existentes ou novas), o negócio e outras
 * pessoas, numa única transação (`fn_criar_negocio`, migration 0270). Cada chamada cria um negócio NOVO (RF-3).
 *
 * Quem autoriza é ESTE código, antes da função: ela é `definer` e não passa pela RLS. Por isso toda referência a um id que o
 * usuário mandou (pessoa, empresa, participantes, funil) é conferida com o cliente de SESSÃO, que enxerga só o que o usuário
 * enxerga; e a regra de INSERT de `crm_leads` (funil visível e, para quem não é gerente, dono visível) é repetida aqui.
 *
 * LGPD: nenhuma mensagem do banco chega ao cliente nem ao log. O `DETAIL` de uma violação única traz o valor da chave
 * (e-mail, telefone), então todo erro é mapeado para uma frase fixa.
 */

type SB = SupabaseClient;

export interface ContextoDoNegocio {
  organizationId: string;
  actorUserId: string;
  papel: Role;
  requestId: string;
  idioma?: Idioma;
}

export interface ResultadoDoNegocio {
  lead_id: string;
  contact_id: string | null;
  company_id: string | null;
  contact_created: boolean;
  company_created: boolean;
  participant_ids: string[];
  /** A pessoa "nova" já existia (corrida ou cadastro paralelo) e foi reaproveitada em vez de duplicada. */
  person_reused: boolean;
  company_reused: boolean;
  /** Mesma `Idempotency-Key` de uma chamada anterior: nada foi criado, é o negócio de antes. */
  replay: boolean;
}

const t = (ctx: ContextoDoNegocio, pt: string) => traduzir(pt, ctx.idioma ?? "pt-BR");
const erro = (ctx: ContextoDoNegocio, status: number, code: string, pt: string) =>
  new ApiError(status, code, undefined, ctx.requestId, t(ctx, pt));

/** A chave do cliente vira `external_id`: reaproveita o índice único (organização, source, external_id) sem tabela nova. */
export const PREFIXO_IDEMPOTENCIA = "idem:";

function violaIndice(err: { code?: string; message?: string; details?: string } | null, indice: string): boolean {
  return err?.code === "23505" && `${err.message ?? ""} ${err.details ?? ""}`.includes(indice);
}
function colisaoDeContato(err: { code?: string; message?: string; details?: string } | null): boolean {
  return err?.code === "23505" && `${err.message ?? ""} ${err.details ?? ""}`.includes("uniq_contacts_org_");
}

async function existeVisivel(supabase: SB, tabela: "contacts" | "crm_companies", organizationId: string, id: string): Promise<boolean> {
  const { data, error } = await supabase.from(tabela).select("id").eq("organization_id", organizationId).eq("id", id).maybeSingle();
  if (error) throw new Error("conferir_visibilidade_falhou");
  return data != null;
}

/** Repete a política `crm_leads_insert` (funil visível e, abaixo de gerente, dono visível): a definer não passa pela RLS. */
async function conferirAlcanceDoFunil(supabase: SB, ctx: ContextoDoNegocio, pipelineId: string, ownerUserId: string | null) {
  const { data: funil, error } = await supabase
    .from("crm_pipelines")
    .select("id")
    .eq("organization_id", ctx.organizationId)
    .eq("id", pipelineId)
    .maybeSingle();
  if (error) throw new Error("conferir_visibilidade_falhou");
  if (!funil) throw erro(ctx, 404, "not_found", "Funil não encontrado.");
  if (ROLE_RANK[ctx.papel] >= ROLE_RANK.manager) return;
  const { data: vê, error: erroRpc } = await supabase.rpc("fn_can_view_lead", {
    p_org: ctx.organizationId,
    p_owner_user_id: ownerUserId,
    p_pipeline: pipelineId,
  });
  if (erroRpc) throw new Error("conferir_visibilidade_falhou");
  if (vê !== true) throw erro(ctx, 403, "forbidden", "Você não pode criar um negócio com este dono neste funil.");
}

function montarPessoaNova(ctx: ContextoDoNegocio, nova: { name: string; email?: string; phone?: string; cpf?: string }) {
  let phone: string | undefined;
  if (nova.phone) {
    phone = canonicalPhoneBR(nova.phone);
    if (!/^\+\d{8,15}$/.test(phone)) throw erro(ctx, 422, "validation_error", "Telefone inválido: use o formato internacional, ex.: +5511987654321.");
  }
  const base: Record<string, unknown> = { name: nova.name, display_name: nova.name, email: nova.email, phone_number: phone };
  if (nova.cpf) Object.assign(base, prepararCpfParaGravar(nova.cpf, ctx.organizationId));
  return { new: base };
}

function montarEmpresaNova(empresa: { name: string; legal_name?: string; cnpj?: string; phone?: string; email?: string }, ctx: ContextoDoNegocio) {
  const cnpj = empresa.cnpj ? normalizeCnpj(empresa.cnpj) : undefined;
  if (cnpj !== undefined && !/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj)) throw erro(ctx, 422, "validation_error", "CNPJ inválido.");
  return { new: { name: empresa.name, legal_name: empresa.legal_name, cnpj, phone: empresa.phone, email: empresa.email } };
}

export async function criarNegocioComposto(args: {
  supabase: SB;
  admin: SB;
  ctx: ContextoDoNegocio;
  /** Já validado e com dono/posição resolvidos pelo handler (o mesmo caminho do cadastro simples). */
  negocio: Record<string, unknown>;
  entrada: Pick<CreateLeadInput, "person" | "company" | "participants">;
  idempotencyKey?: string | null;
}): Promise<ResultadoDoNegocio> {
  const { supabase, admin, ctx, entrada } = args;
  const negocio = { ...args.negocio };
  const pipelineId = String(negocio.pipeline_id);

  await conferirAlcanceDoFunil(supabase, ctx, pipelineId, (negocio.owner_user_id as string | null | undefined) ?? null);

  // Tudo o que o usuário referencia por id tem de estar no ALCANCE dele (a RLS responde pela sessão).
  if (entrada.person && "contact_id" in entrada.person) {
    if (!(await existeVisivel(supabase, "contacts", ctx.organizationId, entrada.person.contact_id))) {
      throw erro(ctx, 404, "not_found", "Pessoa não encontrada.");
    }
  }
  if (entrada.company && "company_id" in entrada.company) {
    if (!(await existeVisivel(supabase, "crm_companies", ctx.organizationId, entrada.company.company_id))) {
      throw erro(ctx, 404, "not_found", "Empresa não encontrada.");
    }
  }
  for (const p of entrada.participants ?? []) {
    if (!(await existeVisivel(supabase, "contacts", ctx.organizationId, p.contact_id))) {
      throw erro(ctx, 404, "not_found", "Pessoa não encontrada.");
    }
  }

  if (args.idempotencyKey) negocio.external_id = `${PREFIXO_IDEMPOTENCIA}${args.idempotencyKey}`;

  let pessoa: Record<string, unknown> | undefined = entrada.person
    ? "contact_id" in entrada.person
      ? { contact_id: entrada.person.contact_id }
      : montarPessoaNova(ctx, entrada.person.new)
    : undefined;
  let empresa: Record<string, unknown> | undefined = entrada.company
    ? "company_id" in entrada.company
      ? { company_id: entrada.company.company_id }
      : montarEmpresaNova(entrada.company.new, ctx)
    : undefined;
  const participantes = (entrada.participants ?? []).map((p) => ({ contact_id: p.contact_id, role: p.role ?? null }));

  let personReused = false;
  let companyReused = false;

  // Uma volta de recuperação por corrida: a pessoa (ou a empresa) "nova" apareceu entre a busca e a gravação.
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const { data, error } = await admin.rpc("fn_criar_negocio", {
      p_org: ctx.organizationId,
      p_actor: ctx.actorUserId,
      p_negocio: negocio,
      p_pessoa: pessoa ?? null,
      p_empresa: empresa ?? null,
      p_participantes: participantes,
    });

    if (!error && data) {
      const r = data as Record<string, unknown>;
      return {
        lead_id: String(r.lead_id),
        contact_id: (r.contact_id as string | null) ?? null,
        company_id: (r.company_id as string | null) ?? null,
        contact_created: r.contact_created === true,
        company_created: r.company_created === true,
        participant_ids: ((r.participant_ids as string[] | null) ?? []).map(String),
        person_reused: personReused,
        company_reused: companyReused,
        replay: false,
      };
    }
    const e = error as { code?: string; message?: string; details?: string };

    // Mesma Idempotency-Key: devolve o negócio de antes, sem criar nada (a função inteira foi desfeita).
    if (args.idempotencyKey && violaIndice(e, "uniq_crm_leads_org_source_external")) {
      const { data: existente } = await supabase
        .from("crm_leads")
        .select("id, contact_id, company_id")
        .eq("organization_id", ctx.organizationId)
        .eq("source", String(negocio.source ?? "manual"))
        .eq("external_id", String(negocio.external_id))
        .maybeSingle();
      if (!existente) throw erro(ctx, 409, "idempotency_conflict", "Esta chave de idempotência já foi usada por outra pessoa.");
      const l = existente as { id: string; contact_id: string | null; company_id: string | null };
      return {
        lead_id: l.id, contact_id: l.contact_id, company_id: l.company_id, contact_created: false, company_created: false,
        participant_ids: [], person_reused: false, company_reused: false, replay: true,
      };
    }

    // Corrida na pessoa nova: reaproveita a existente (visível) ou recusa sem dizer quem é (fora do alcance).
    if (tentativa === 0 && colisaoDeContato(e) && entrada.person && "new" in entrada.person) {
      const n = entrada.person.new;
      const achada = await resolverIdentidade(
        supabase,
        ctx.organizationId,
        { cpf: n.cpf, phone: n.phone ? canonicalPhoneBR(n.phone) : undefined, email: n.email },
        ordemDeIdentidade(null),
      );
      if (achada.status === "achou") {
        pessoa = { contact_id: achada.contact_id };
        personReused = true;
        continue;
      }
      if (achada.status === "fora_do_alcance") {
        throw erro(ctx, 409, "contact_exists_out_of_scope", "Esta pessoa já existe e está fora do seu alcance. Peça a um gerente.");
      }
      throw erro(ctx, 409, "contact_conflict", "Já existe uma pessoa com estes dados. Busque-a antes de criar uma nova.");
    }

    // Corrida na empresa nova: o CNPJ já existe.
    if (tentativa === 0 && violaIndice(e, "uniq_crm_companies_org_cnpj") && entrada.company && "new" in entrada.company) {
      const achada = await resolverEmpresa(supabase, ctx.organizationId, { cnpj: entrada.company.new.cnpj });
      if (achada.status === "achou") {
        empresa = { company_id: achada.company_id };
        companyReused = true;
        continue;
      }
      throw erro(ctx, 409, "company_conflict", "Já existe uma empresa com este CNPJ fora do seu alcance.");
    }

    if (e.code === "P0002") throw erro(ctx, e.message?.includes("stage") ? 422 : 404, e.message?.includes("stage") ? "stage_pipeline_mismatch" : "not_found", "Pessoa, empresa ou etapa não encontrada.");
    if (e.code === "23514" && e.message?.includes("participant_is_principal")) {
      throw erro(ctx, 422, "validation_error", "A pessoa principal não pode ser também participante.");
    }
    // Sem `e.message`: o DETAIL de uma violação traz o valor da chave (e-mail, telefone).
    throw erro(ctx, 500, "internal_error", "Falha ao criar o negócio.");
  }
  throw erro(ctx, 500, "internal_error", "Falha ao criar o negócio.");
}
