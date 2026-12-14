import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql, writeCountAs } from "./gov-helpers";

/**
 * NEGÓCIO COMO CENTRO — T1 (schema), migration 0268 (`docs/specs/sdd/negocio-como-centro/`).
 *
 *  - CA-4: vincular o negócio a uma empresa NÃO mexe em `contacts.company_id` da pessoa.
 *  - CA-5: o BANCO recusa empresa e participante de OUTRA organização (FK composta, não só a rota).
 *  - CA-6: quem não vê o negócio (`fn_can_view_lead`) não vê os participantes dele.
 *  - CA-7: `fn_can_view_lead` segue com as mesmas assinaturas (nada nesta migration a reescreve).
 *  - D4: o backfill copia a empresa da pessoa UMA vez e re-aplicar é um no-op.
 *
 * Sabotagem (feita à mão, ver o PR): remover `crm_leads_company_fk` ou `crm_lead_participants_contact_org_fk` reprova o CA-5.
 */

const id = (bloco: string, n: number) => `0268aaaa-${bloco}-4000-8000-00000000000${n}`;
const ORG = id("0000", 1);
const ORG_B = id("0000", 2);
const ADMIN = id("1111", 1);
const AG_A = id("1111", 2); // agent com acesso ao funil A
const AG_B = id("1111", 3); // agent SEM acesso ao funil A (só ao B)
const DE_FORA = id("1111", 4); // admin só da ORG_B
const EMPRESA = id("2222", 1);
const EMPRESA_FORA = id("2222", 2);
const PESSOA = id("3333", 1); // principal; tem EMPRESA no cadastro
const OUTRA = id("3333", 2);
const PESSOA_FORA = id("3333", 3);
const FUNIL_A = id("4444", 1);
const FUNIL_B = id("4444", 2);
const ETAPA_A = id("5555", 1);
const ETAPA_B = id("5555", 2);
const NEG_A = id("6666", 1);
const NEG_ANTIGO = id("6666", 2); // criado ANTES do backfill, sem empresa
const PART = id("7777", 1);

function erroDe(comando: string): string {
  try {
    sql(comando);
    return "";
  } catch (err) {
    return String((err as { stderr?: Buffer | string }).stderr ?? "");
  }
}

function escrever(quem: string, comando: string): string {
  try {
    return String(writeCountAs(quem, comando));
  } catch (err) {
    const stderr = String((err as { stderr?: Buffer | string }).stderr ?? "");
    if (stderr.includes("permission denied")) return "recusado";
    throw err;
  }
}

const interruptor = (ligado: boolean) =>
  sql(
    ligado
      ? `update public.organizations set settings = jsonb_set(coalesce(settings,'{}'::jsonb), '{unit_access}', '{"enabled": true}'::jsonb) where id = '${ORG}'`
      : `update public.organizations set settings = coalesce(settings,'{}'::jsonb) - 'unit_access' where id = '${ORG}'`,
  );

const le = (quem: string, participante: string) =>
  countAs(quem, `select count(*) from public.crm_lead_participants where id = '${participante}'`);

beforeAll(() => {
  const usuarios = [
    [ADMIN, "admin", ORG],
    [AG_A, "agent", ORG],
    [AG_B, "agent", ORG],
    [DE_FORA, "admin", ORG_B],
  ] as const;
  sql(`
    insert into auth.users (id, email) values ${usuarios.map(([u], i) => `('${u}', 'neg-${i}@invariant.test')`).join(", ")} on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'neg-inv', 'Negocio', 'Negocio', '{"visibility_mode": "all"}'::jsonb),
      ('${ORG_B}', 'neg-inv-b', 'Outra', 'Outra', '{"visibility_mode": "all"}'::jsonb) on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ${usuarios.map(([u, role, org]) => `('${u}', '${org}', '${role}', now())`).join(", ")} on conflict do nothing;
    insert into public.crm_companies (id, organization_id, name) values
      ('${EMPRESA}', '${ORG}', 'Empresa da pessoa'), ('${EMPRESA_FORA}', '${ORG_B}', 'Empresa de fora') on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name, company_id) values
      ('${PESSOA}', '${ORG}', 'Pessoa', '${EMPRESA}'), ('${OUTRA}', '${ORG}', 'Outra pessoa', null),
      ('${PESSOA_FORA}', '${ORG_B}', 'Pessoa de fora', null) on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug) values
      ('${FUNIL_A}', '${ORG}', 'Funil A', 'funil-a-neg'), ('${FUNIL_B}', '${ORG}', 'Funil B', 'funil-b-neg') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${ETAPA_A}', '${ORG}', '${FUNIL_A}', 'Entrada A', 'entrada-a', 1), ('${ETAPA_B}', '${ORG}', '${FUNIL_B}', 'Entrada B', 'entrada-b', 1) on conflict do nothing;
    insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values
      ('${ORG}', '${FUNIL_A}', '${AG_A}'), ('${ORG}', '${FUNIL_B}', '${AG_B}') on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, contact_id, title) values
      ('${NEG_A}', '${ORG}', '${FUNIL_A}', '${ETAPA_A}', '${PESSOA}', 'Negócio A'),
      ('${NEG_ANTIGO}', '${ORG}', '${FUNIL_A}', '${ETAPA_A}', '${PESSOA}', 'Negócio antigo') on conflict do nothing;
    insert into public.crm_lead_participants (id, organization_id, lead_id, contact_id, role) values
      ('${PART}', '${ORG}', '${NEG_A}', '${OUTRA}', 'Sócio') on conflict do nothing;
  `);
});

describe("CA-4 · a empresa do negócio é do negócio", () => {
  it("vincular o negócio a uma empresa não altera a empresa da pessoa", () => {
    sql(`update public.crm_leads set company_id = '${EMPRESA}' where id = '${NEG_A}'`);
    expect(sql(`select company_id::text from public.contacts where id = '${PESSOA}'`).trim()).toContain(EMPRESA);
    sql(`update public.crm_leads set company_id = null where id = '${NEG_A}'`);
    expect(sql(`select company_id::text from public.contacts where id = '${PESSOA}'`).trim()).toContain(EMPRESA);
  });

  it("apagar a empresa não apaga o negócio: só zera company_id", () => {
    sql(`
      insert into public.crm_companies (id, organization_id, name) values ('${id("2222", 3)}', '${ORG}', 'Efêmera') on conflict do nothing;
      update public.crm_leads set company_id = '${id("2222", 3)}' where id = '${NEG_A}';
      delete from public.crm_companies where id = '${id("2222", 3)}';
    `);
    expect(sql(`select count(*) from public.crm_leads where id = '${NEG_A}' and company_id is null`).trim()).toMatch(/1$/);
  });
});

describe("CA-5 · o banco recusa o que é de outra organização", () => {
  it("empresa de outra organização no negócio é recusada pela FK composta", () => {
    expect(erroDe(`update public.crm_leads set company_id = '${EMPRESA_FORA}' where id = '${NEG_A}'`)).toContain("crm_leads_company_fk");
  });

  it("participante cuja pessoa é de outra organização é recusado", () => {
    expect(
      erroDe(`insert into public.crm_lead_participants (organization_id, lead_id, contact_id) values ('${ORG}', '${NEG_A}', '${PESSOA_FORA}')`),
    ).toContain("crm_lead_participants_contact_org_fk");
  });

  it("participante num negócio de outra organização é recusado", () => {
    expect(
      erroDe(`insert into public.crm_lead_participants (organization_id, lead_id, contact_id) values ('${ORG_B}', '${NEG_A}', '${PESSOA_FORA}')`),
    ).toContain("crm_lead_participants_lead_fk");
  });

  it("a mesma pessoa não entra duas vezes no mesmo negócio, e o papel tem limite", () => {
    expect(erroDe(`insert into public.crm_lead_participants (organization_id, lead_id, contact_id) values ('${ORG}', '${NEG_A}', '${OUTRA}')`)).toContain(
      "crm_lead_participants_unique",
    );
    expect(
      erroDe(`insert into public.crm_lead_participants (organization_id, lead_id, contact_id, role) values ('${ORG}', '${NEG_ANTIGO}', '${OUTRA}', '${"x".repeat(61)}')`),
    ).toContain("crm_lead_participants_role_check");
  });
});

describe("CA-6 e CA-7 · quem vê o negócio vê os participantes, e só ele", () => {
  it("lê quem vê o negócio; o agente do outro funil e a outra organização não", () => {
    interruptor(true);
    try {
      expect(le(ADMIN, PART)).toBe(1);
      expect(le(AG_A, PART)).toBe(1);
      expect(le(AG_B, PART)).toBe(0);
      expect(le(DE_FORA, PART)).toBe(0);
    } finally {
      interruptor(false);
    }
  });

  it("o navegador não escreve em participantes", () => {
    expect(escrever(ADMIN, `insert into public.crm_lead_participants (organization_id, lead_id, contact_id) values ('${ORG}', '${NEG_ANTIGO}', '${OUTRA}')`)).toBe("recusado");
    expect(escrever(ADMIN, `update public.crm_lead_participants set role = 'x' where id = '${PART}'`)).toBe("recusado");
    expect(escrever(ADMIN, `delete from public.crm_lead_participants where id = '${PART}'`)).toBe("recusado");
  });

  it("CA-7: fn_can_view_lead segue com as duas assinaturas de antes (2 e 3 argumentos)", () => {
    const assinaturas = sql(
      `select string_agg(pg_get_function_identity_arguments(oid), ' | ' order by 1) from pg_proc where proname = 'fn_can_view_lead' and pronamespace = 'public'::regnamespace`,
    );
    expect(assinaturas).toContain("p_org uuid, p_owner_user_id uuid");
    expect(assinaturas).toContain("p_org uuid, p_owner_user_id uuid, p_pipeline uuid");
  });
});

describe("D4 · o backfill copia a empresa da pessoa uma vez e é idempotente", () => {
  it("negócio sem empresa recebe a da pessoa; re-aplicar não muda nada e não sobrescreve uma escolha", () => {
    sql(`update public.crm_leads set company_id = null where id = '${NEG_ANTIGO}'`);
    const backfill = `
      update public.crm_leads l set company_id = c.company_id
        from public.contacts c
       where l.contact_id = c.id and c.organization_id = l.organization_id and l.company_id is null and c.company_id is not null`;
    sql(backfill);
    expect(sql(`select company_id::text from public.crm_leads where id = '${NEG_ANTIGO}'`)).toContain(EMPRESA);
    // quem já tinha escolhido outra empresa não é sobrescrito, e rodar de novo é no-op
    const outra = id("2222", 4);
    sql(`insert into public.crm_companies (id, organization_id, name) values ('${outra}', '${ORG}', 'Escolhida') on conflict do nothing;
         update public.crm_leads set company_id = '${outra}' where id = '${NEG_ANTIGO}';`);
    sql(backfill);
    expect(sql(`select company_id::text from public.crm_leads where id = '${NEG_ANTIGO}'`)).toContain(outra);
  });
});
