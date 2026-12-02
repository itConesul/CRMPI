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
const ADMIN_A = "0247aaaa-1111-4000-8000-000000000005";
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

// ── Endereço e inscrições (#171, migration 0248, RF-7, RF-8) ─────────────────────────────────────────────────
const COLUNAS_DE_ENDERECO = [
  "postal_code",
  "street",
  "street_number",
  "address_complement",
  "district",
  "city",
  "state",
] as const;

/** Um endereço de teste: o valor de cada parte é o nome da coluna, para a asserção dizer qual falhou. */
function enderecoDe(prefixo: string): Record<string, string> {
  return Object.fromEntries(COLUNAS_DE_ENDERECO.map((c) => [c, `${prefixo}-${c}`]));
}
const valoresSql = (e: Record<string, string>) => COLUNAS_DE_ENDERECO.map((c) => `'${e[c]}'`).join(", ");
const colunasSql = COLUNAS_DE_ENDERECO.join(", ");

function leitura(contato: string, coluna: string): string {
  return valor(`select coalesce(${coluna}::text, '<nulo>') from public.contacts where id = '${contato}';`);
}

describe("as colunas da 0248", () => {
  it.each(COLUNAS_DE_ENDERECO)("contacts e crm_companies têm %s, anulável e em texto", (coluna) => {
    for (const tabela of ["contacts", "crm_companies"]) {
      expect(
        valor(`select data_type || ' ' || is_nullable from information_schema.columns
                 where table_schema = 'public' and table_name = '${tabela}' and column_name = '${coluna}';`),
      ).toBe("text YES");
    }
  });

  it.each(["state_registration", "municipal_registration"])("só a empresa tem %s", (coluna) => {
    expect(valor(`select count(*) from information_schema.columns where table_schema = 'public'
                    and table_name = 'crm_companies' and column_name = '${coluna}';`)).toBe("1");
    expect(valor(`select count(*) from information_schema.columns where table_schema = 'public'
                    and table_name = 'contacts' and column_name = '${coluna}';`)).toBe("0");
  });

  it("a empresa guarda o endereço e as inscrições como digitados, com pontuação", () => {
    const e = enderecoDe("emp");
    const empresa = valor(
      `with w as (insert into public.crm_companies (organization_id, name, ${colunasSql}, state_registration, municipal_registration)
                  values ('${ORG_A}', 'Com endereço', ${valoresSql(e)}, '123.456.789-00', 'M-12/34') returning id)
       select id from w;`,
    );
    expect(valor(`select street || '|' || state_registration || '|' || municipal_registration
                    from public.crm_companies where id = '${empresa}';`)).toBe("emp-street|123.456.789-00|M-12/34");
  });
});

describe("anonimizar o contato zera cada parte do endereço (CA-7)", () => {
  const VIZINHO = id(41);

  it.each(COLUNAS_DE_ENDERECO.map((c, i) => [c, id(100 + i)] as const))("%s, pela função REAL da cascata", (coluna, alvo) => {
    const e = enderecoDe("lgpd");
    sql(`
      insert into public.contacts (id, organization_id, display_name, ${colunasSql})
        values ('${alvo}', '${ORG_A}', 'Emp Inv Endereco', ${valoresSql(e)});
      insert into public.contacts (id, organization_id, display_name, ${colunasSql})
        values ('${VIZINHO}', '${ORG_A}', 'Emp Inv Vizinho', ${valoresSql(e)})
        on conflict (id) do nothing;
      select public.fn_lgpd_cascade_redact_contact('${ORG_A}', '${alvo}', gen_random_uuid());
    `);
    expect(leitura(alvo, coluna)).toBe("<nulo>");
    // O controle: quem NÃO foi anonimizado segue com o endereço.
    expect(leitura(VIZINHO, coluna)).toBe(`lgpd-${coluna}`);
  });

  it("a função do passo 1 da rota de anonimização (fn_lgpd_anonymize_contact) também zera", () => {
    const alvo = id(42);
    sql(`insert into public.contacts (id, organization_id, display_name, ${colunasSql})
           values ('${alvo}', '${ORG_A}', 'Emp Inv Rota', ${valoresSql(enderecoDe("rota"))});
         insert into auth.users (id, email) values ('${ADMIN_A}', 'emp-admin-a@invariant.test') on conflict do nothing;
         insert into public.user_organizations (user_id, organization_id, role, accepted_at)
           values ('${ADMIN_A}', '${ORG_A}', 'admin', now()) on conflict do nothing;
         set role authenticated;
         select set_config('request.jwt.claims', '{"sub":"${ADMIN_A}"}', false);
         select public.fn_lgpd_anonymize_contact('${ORG_A}', '${alvo}');`);
    for (const coluna of COLUNAS_DE_ENDERECO) expect(leitura(alvo, coluna), coluna).toBe("<nulo>");
  });
});

describe("mesclar e o endereço (Q9: tudo ou nada)", () => {
  /** Cria principal e absorvido(s) com os endereços dados (null = sem endereço) e junta. */
  function juntar(base: number, principal: Record<string, string> | null, absorvidos: Array<Record<string, string> | null>) {
    const linha = (n: number, e: Record<string, string> | null) =>
      e
        ? `('${id(n)}', '${ORG_A}', 'Q9 ${n}', ${valoresSql(e)})`
        : `('${id(n)}', '${ORG_A}', 'Q9 ${n}', ${COLUNAS_DE_ENDERECO.map(() => "null").join(", ")})`;
    const todos = [principal, ...absorvidos].map((e, i) => linha(base + i, e)).join(",\n");
    const ids = absorvidos.map((_, i) => `'${id(base + 1 + i)}'`).join(", ");
    sql(`
      insert into public.contacts (id, organization_id, display_name, ${colunasSql}) values ${todos};
      select public.fn_mesclar_contatos('${ORG_A}', '${id(base)}', array[${ids}]::uuid[]);
    `);
    return id(base);
  }
  const endereco = (contato: string) =>
    COLUNAS_DE_ENDERECO.map((c) => leitura(contato, c));

  it("principal sem endereço herda o do absorvido, inteiro", () => {
    const p = juntar(50, null, [enderecoDe("abs")]);
    expect(endereco(p)).toEqual(COLUNAS_DE_ENDERECO.map((c) => `abs-${c}`));
  });

  it("principal com endereço PARCIAL mantém só o seu, sem completar com o do absorvido", () => {
    const parcial = Object.fromEntries(COLUNAS_DE_ENDERECO.map((c) => [c, c === "city" ? "Cidade do principal" : ""]));
    const p = id(60);
    sql(`
      insert into public.contacts (id, organization_id, display_name, city) values ('${p}', '${ORG_A}', 'Q9 parcial', '${parcial.city}');
      insert into public.contacts (id, organization_id, display_name, ${colunasSql})
        values ('${id(61)}', '${ORG_A}', 'Q9 abs', ${valoresSql(enderecoDe("abs"))});
      select public.fn_mesclar_contatos('${ORG_A}', '${p}', array['${id(61)}']::uuid[]);
    `);
    expect(endereco(p)).toEqual(COLUNAS_DE_ENDERECO.map((c) => (c === "city" ? "Cidade do principal" : "<nulo>")));
  });

  it("principal com endereço completo mantém o dele", () => {
    const p = juntar(70, enderecoDe("pri"), [enderecoDe("abs")]);
    expect(endereco(p)).toEqual(COLUNAS_DE_ENDERECO.map((c) => `pri-${c}`));
  });

  it("dois absorvidos com endereço: herda UM inteiro (o cadastro mais antigo), sem misturar", () => {
    const p = juntar(80, null, [enderecoDe("antigo"), enderecoDe("novo")]);
    expect(endereco(p)).toEqual(COLUNAS_DE_ENDERECO.map((c) => `antigo-${c}`));
  });

  it("endereço só com espaços conta como vazio", () => {
    const p = id(90);
    sql(`
      insert into public.contacts (id, organization_id, display_name, street) values ('${p}', '${ORG_A}', 'Q9 branco', '   ');
      insert into public.contacts (id, organization_id, display_name, ${colunasSql})
        values ('${id(91)}', '${ORG_A}', 'Q9 abs', ${valoresSql(enderecoDe("abs"))});
      select public.fn_mesclar_contatos('${ORG_A}', '${p}', array['${id(91)}']::uuid[]);
    `);
    expect(endereco(p)).toEqual(COLUNAS_DE_ENDERECO.map((c) => `abs-${c}`));
  });
});

describe("o aviso da Q7 (0249): anonimizar um contato com empresa abre um item na Central", () => {
  const itens = (empresa: string, extra = "") =>
    Number(
      valor(
        `select count(*) from public.agent_inbox_items
          where organization_id = '${ORG_A}' and kind = 'company_data_review' and ref_kind = 'company' and ref_id = '${empresa}' ${extra};`,
      ),
    );
  const contatoDa = (n: number, empresa: string | null) =>
    sql(`insert into public.contacts (id, organization_id, display_name, company_id)
           values ('${id(n)}', '${ORG_A}', 'Q7 Pessoa ${n}', ${empresa ? `'${empresa}'` : "null"});`);
  const anonimizar = (n: number) =>
    sql(`select public.fn_lgpd_cascade_redact_contact('${ORG_A}', '${id(n)}', gen_random_uuid());`);

  it("abre UM item, com a empresa como referência, e o texto não repete dado da pessoa", () => {
    const empresa = novaEmpresa("Q7 Padaria Sol");
    contatoDa(600, empresa);
    anonimizar(600);
    expect(itens(empresa)).toBe(1);
    const texto = valor(
      `select title || ' ' || coalesce(body, '') from public.agent_inbox_items where kind = 'company_data_review' and ref_id = '${empresa}';`,
    );
    expect(texto).not.toMatch(/Q7 Pessoa|Padaria Sol/);
    expect(texto).toContain("endereço");
    expect(texto).toContain("inscrições");
    expect(valor(`select severity || ' ' || status from public.agent_inbox_items where ref_id = '${empresa}';`)).toBe("warn open");
  });

  it("contato sem empresa não abre aviso", () => {
    const antes = Number(valor(`select count(*) from public.agent_inbox_items where kind = 'company_data_review';`));
    contatoDa(601, null);
    anonimizar(601);
    expect(Number(valor(`select count(*) from public.agent_inbox_items where kind = 'company_data_review';`))).toBe(antes);
  });

  it("um aviso aberto por empresa: o segundo contato anonimizado não abre outro", () => {
    const empresa = novaEmpresa("Q7 Dois contatos");
    contatoDa(602, empresa);
    contatoDa(603, empresa);
    anonimizar(602);
    anonimizar(603);
    expect(itens(empresa)).toBe(1);
  });

  it("resolvido o aviso, a próxima anonimização abre outro", () => {
    const empresa = novaEmpresa("Q7 Depois de resolver");
    contatoDa(604, empresa);
    contatoDa(605, empresa);
    anonimizar(604);
    sql(`update public.agent_inbox_items set status = 'resolved' where kind = 'company_data_review' and ref_id = '${empresa}';`);
    anonimizar(605);
    expect(itens(empresa)).toBe(2);
    expect(itens(empresa, "and status = 'open'")).toBe(1);
  });

  it("a função do passo 1 da rota (fn_lgpd_anonymize_contact) também abre", () => {
    const empresa = novaEmpresa("Q7 Pela rota");
    contatoDa(606, empresa);
    sql(`insert into auth.users (id, email) values ('${ADMIN_A}', 'emp-admin-a@invariant.test') on conflict do nothing;
         insert into public.user_organizations (user_id, organization_id, role, accepted_at)
           values ('${ADMIN_A}', '${ORG_A}', 'admin', now()) on conflict do nothing;
         set role authenticated;
         select set_config('request.jwt.claims', '{"sub":"${ADMIN_A}"}', false);
         select public.fn_lgpd_anonymize_contact('${ORG_A}', '${id(606)}');`);
    expect(itens(empresa)).toBe(1);
  });

  it("o aviso nasce na organização da empresa, e a função do gatilho não é alcançável por anon nem authenticated", () => {
    const empresa = novaEmpresa("Q7 Organização");
    contatoDa(607, empresa);
    anonimizar(607);
    expect(valor(`select organization_id from public.agent_inbox_items where kind = 'company_data_review' and ref_id = '${empresa}';`)).toBe(ORG_A);
    for (const papel of ["anon", "authenticated"]) {
      expect(
        valor(`select has_function_privilege('${papel}', 'public.fn_contato_anonimizado_avisa_empresa()', 'execute');`),
        papel,
      ).toBe("f");
    }
  });
});
