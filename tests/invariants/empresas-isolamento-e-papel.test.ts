import { beforeAll, describe, expect, it } from "vitest";

import { countAs, lastLine, sql, writeCountAs } from "./gov-helpers";

/**
 * EMPRESAS DOS CONTATOS (#171, migration 0247), contra o Postgres que nasce do `baseline.sql`.
 *
 * Prova: isolamento entre organizações (lendo, escrevendo e pela FK composta), escrita por papel,
 * CNPJ único por organização, apagar empresa sem apagar contato nem negócio, o vínculo na
 * anonimização (Q1) e na mesclagem (Q2).
 *
 * A sessão de suporte somente leitura é provada pela presença das três policies restritivas; o
 * comportamento de `fn_support_write_allowed` é medido em `suporte-temporario.test.ts`.
 */

const ORG_A = "0247aaaa-0000-4000-8000-000000000001";
const ORG_B = "0247bbbb-0000-4000-8000-000000000002";
const VIEWER_A = "0247aaaa-1111-4000-8000-000000000001";
const AGENT_A = "0247aaaa-1111-4000-8000-000000000002";
const MANAGER_A = "0247aaaa-1111-4000-8000-000000000003";
const OTHER_AGENT_A = "0247aaaa-1111-4000-8000-000000000004";
const ADMIN_B = "0247bbbb-1111-4000-8000-000000000001";

const COMPANY_A = "0247aaaa-2222-4000-8000-000000000001";
const COMPANY_B = "0247bbbb-2222-4000-8000-000000000001";
const PIPELINE_A = "0247aaaa-3333-4000-8000-000000000001";
const STAGE_A = "0247aaaa-3333-4000-8000-000000000002";

const id = (n: number) => `0247aaaa-4444-4000-8000-${String(n).padStart(12, "0")}`;
const CONTACT_LINKED = id(1);
const CONTACT_ANON = id(2);
const CONTACT_B = "0247bbbb-4444-4000-8000-000000000001";
const LEAD_OF_OTHER = "0247aaaa-5555-4000-8000-000000000001";

/** Roda como superusuário e devolve o texto do erro; falha se o comando PASSAR. */
function falhaCom(script: string): string {
  try {
    sql(script);
  } catch (e) {
    const err = e as { stderr?: Buffer | string; message?: string };
    return String(err.stderr ?? "") + String(err.message ?? "");
  }
  throw new Error(`o comando passou — a trava não existe neste banco:\n${script}`);
}

function valor(query: string): string {
  return lastLine(sql(query));
}

function novaEmpresa(nome: string): string {
  return valor(
    `with w as (insert into public.crm_companies (organization_id, name) values ('${ORG_A}', '${nome}') returning id)
       select id from w;`,
  );
}

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${VIEWER_A}', 'emp-viewer-a@invariant.test'),
      ('${AGENT_A}', 'emp-agent-a@invariant.test'),
      ('${MANAGER_A}', 'emp-manager-a@invariant.test'),
      ('${OTHER_AGENT_A}', 'emp-agent-a2@invariant.test'),
      ('${ADMIN_B}', 'emp-admin-b@invariant.test')
      on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG_A}', 'emp-inv-a', 'Empresas Inv A', 'Emp Inv A'),
      ('${ORG_B}', 'emp-inv-b', 'Empresas Inv B', 'Emp Inv B')
      on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${VIEWER_A}', '${ORG_A}', 'viewer', now()),
      ('${AGENT_A}', '${ORG_A}', 'agent', now()),
      ('${MANAGER_A}', '${ORG_A}', 'manager', now()),
      ('${OTHER_AGENT_A}', '${ORG_A}', 'agent', now()),
      ('${ADMIN_B}', '${ORG_B}', 'admin', now())
      on conflict do nothing;
    insert into public.crm_companies (id, organization_id, name, cnpj) values
      ('${COMPANY_A}', '${ORG_A}', 'Empresa A', '12ABC34501DE35'),
      ('${COMPANY_B}', '${ORG_B}', 'Empresa B', '12345678000195')
      on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name, company_id) values
      ('${CONTACT_LINKED}', '${ORG_A}', 'Emp Inv Contato', '${COMPANY_A}'),
      ('${CONTACT_ANON}', '${ORG_A}', 'Emp Inv Anonimizar', '${COMPANY_A}'),
      ('${CONTACT_B}', '${ORG_B}', 'Emp Inv Contato B', '${COMPANY_B}')
      on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug)
      values ('${PIPELINE_A}', '${ORG_A}', 'Emp Inv', 'emp-inv') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position)
      values ('${STAGE_A}', '${ORG_A}', '${PIPELINE_A}', 'Novo', 'novo', 1000) on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, contact_id, owner_user_id)
      values ('${LEAD_OF_OTHER}', '${ORG_A}', '${PIPELINE_A}', '${STAGE_A}', 'Negocio alheio',
              '${CONTACT_LINKED}', '${OTHER_AGENT_A}')
      on conflict do nothing;
  `);
});

describe("isolamento entre organizações", () => {
  it.each([
    ["A lê a de B", AGENT_A, COMPANY_B],
    ["B lê a de A", ADMIN_B, COMPANY_A],
  ])("%s: zero linhas", (_nome, usuario, empresa) => {
    expect(countAs(usuario, `select count(*) from public.crm_companies where id = '${empresa}';`)).toBe(0);
  });

  it("cada uma lê a própria (controle positivo)", () => {
    expect(countAs(AGENT_A, `select count(*) from public.crm_companies where id = '${COMPANY_A}';`)).toBe(1);
    expect(countAs(ADMIN_B, `select count(*) from public.crm_companies where id = '${COMPANY_B}';`)).toBe(1);
  });

  it("admin de B não insere nem altera empresa em A", () => {
    expect(
      writeCountAs(ADMIN_B, `insert into public.crm_companies (organization_id, name) values ('${ORG_A}', 'Intrusa')`),
    ).toBe(0);
    expect(writeCountAs(ADMIN_B, `update public.crm_companies set name = 'x' where id = '${COMPANY_A}'`)).toBe(0);
  });

  it("a FK composta está validada (entrou NOT VALID e foi validada à parte)", () => {
    expect(
      valor(`select convalidated from pg_constraint where conname = 'contacts_company_fk' and conrelid = 'public.contacts'::regclass;`),
    ).toBe("t");
  });

  it("a FK composta recusa contato de B apontando para empresa de A", () => {
    expect(
      falhaCom(`update public.contacts set company_id = '${COMPANY_A}' where id = '${CONTACT_B}';`),
    ).toContain("contacts_company_fk");
  });
});

describe("escrita por papel", () => {
  it("viewer lê e não insere, não altera, não apaga", () => {
    expect(countAs(VIEWER_A, `select count(*) from public.crm_companies where id = '${COMPANY_A}';`)).toBe(1);
    expect(
      writeCountAs(VIEWER_A, `insert into public.crm_companies (organization_id, name) values ('${ORG_A}', 'Do viewer')`),
    ).toBe(0);
    expect(writeCountAs(VIEWER_A, `update public.crm_companies set name = 'x' where id = '${COMPANY_A}'`)).toBe(0);
    expect(writeCountAs(VIEWER_A, `delete from public.crm_companies where id = '${COMPANY_A}'`)).toBe(0);
  });

  it("agent insere e altera, mas não apaga; manager apaga", () => {
    expect(
      writeCountAs(AGENT_A, `insert into public.crm_companies (organization_id, name) values ('${ORG_A}', 'Do agent')`),
    ).toBe(1);
    expect(writeCountAs(AGENT_A, `update public.crm_companies set notes = 'x' where name = 'Do agent'`)).toBe(1);
    expect(writeCountAs(AGENT_A, `delete from public.crm_companies where name = 'Do agent'`)).toBe(0);
    expect(writeCountAs(MANAGER_A, `delete from public.crm_companies where name = 'Do agent'`)).toBe(1);
  });

  it("as três policies restritivas de suporte existem na tabela nova", () => {
    expect(
      valor(`select count(*) from pg_policies where schemaname = 'public' and tablename = 'crm_companies'
               and permissive = 'RESTRICTIVE' and policyname like 'support_write_%';`),
    ).toBe("3");
  });

  it("anon não tem privilégio nenhum na tabela", () => {
    expect(
      valor(`select count(*) from information_schema.role_table_grants
               where table_schema = 'public' and table_name = 'crm_companies' and grantee = 'anon';`),
    ).toBe("0");
  });
});

describe("CNPJ", () => {
  it("é único na organização e livre entre organizações", () => {
    expect(
      falhaCom(`insert into public.crm_companies (organization_id, name, cnpj) values ('${ORG_A}', 'Repetida', '12ABC34501DE35');`),
    ).toContain("uniq_crm_companies_org_cnpj");
    sql(`insert into public.crm_companies (organization_id, name, cnpj) values ('${ORG_B}', 'Mesma em B', '12ABC34501DE35');`);
  });

  it("o banco só aceita a forma normalizada", () => {
    expect(
      falhaCom(`insert into public.crm_companies (organization_id, name, cnpj) values ('${ORG_A}', 'Mascara', '12.345.678/0001-95');`),
    ).toContain("check");
  });

  it("empresas sem CNPJ não colidem", () => {
    novaEmpresa("Sem CNPJ 1");
    novaEmpresa("Sem CNPJ 2");
  });
});

describe("o vínculo", () => {
  it("o agent, em own_and_unassigned, não vê o negócio alheio de um contato da empresa", () => {
    const negocios = `select count(*) from public.crm_leads l join public.contacts c on c.id = l.contact_id
                        where c.company_id = '${COMPANY_A}' and l.id = '${LEAD_OF_OTHER}';`;
    expect(countAs(AGENT_A, negocios)).toBe(0);
    expect(countAs(MANAGER_A, negocios)).toBe(1);
  });

  it("apagar a empresa deixa contato e negócio, sem vínculo e na mesma organização", () => {
    const empresa = novaEmpresa("A apagar");
    sql(`
      insert into public.contacts (id, organization_id, display_name, company_id)
        values ('${id(10)}', '${ORG_A}', 'Fica', '${empresa}');
      insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, contact_id)
        values ('${id(11)}', '${ORG_A}', '${PIPELINE_A}', '${STAGE_A}', 'Fica', '${id(10)}');
      delete from public.crm_companies where id = '${empresa}';
    `);
    expect(
      valor(`select coalesce(company_id::text, 'nulo') || ' ' || organization_id from public.contacts where id = '${id(10)}';`),
    ).toBe(`nulo ${ORG_A}`);
    expect(valor(`select count(*) from public.crm_leads where id = '${id(11)}' and contact_id = '${id(10)}';`)).toBe("1");
  });

  it("anonimizar o contato desfaz o vínculo e mantém a empresa (Q1)", () => {
    sql(`update public.contacts set is_anonymized = true, anonymized_at = now() where id = '${CONTACT_ANON}';`);
    expect(valor(`select coalesce(company_id::text, 'nulo') from public.contacts where id = '${CONTACT_ANON}';`)).toBe("nulo");
    expect(valor(`select count(*) from public.crm_companies where id = '${COMPANY_A}';`)).toBe("1");
  });

  it.each([
    ["o principal com empresa mantém a dele", 20, true],
    ["o principal sem empresa herda a do absorvido", 30, false],
  ])("mesclar: %s (Q2)", (_nome, base, principalTemEmpresa) => {
    const doPrincipal = novaEmpresa(`Principal ${base}`);
    const doAbsorvido = novaEmpresa(`Absorvido ${base}`);
    sql(`
      insert into public.contacts (id, organization_id, display_name, company_id) values
        ('${id(base)}', '${ORG_A}', 'Principal', ${principalTemEmpresa ? `'${doPrincipal}'` : "null"}),
        ('${id(base + 1)}', '${ORG_A}', 'Absorvido', '${doAbsorvido}');
      select public.fn_mesclar_contatos('${ORG_A}', '${id(base)}', array['${id(base + 1)}']::uuid[]);
    `);
    expect(valor(`select company_id from public.contacts where id = '${id(base)}';`)).toBe(
      principalTemEmpresa ? doPrincipal : doAbsorvido,
    );
  });
});
