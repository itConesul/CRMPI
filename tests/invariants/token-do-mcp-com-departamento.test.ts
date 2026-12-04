import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * O TOKEN DO MCP TEM ALCANCE (T1 da T3.6 da #67; CA-9 da spec `67-t3-6-mcp-com-departamento`).
 *
 * A migration 0252 acrescenta `api_tokens.department_scope`, a tabela `api_token_departments` e `fn_criar_api_token`. O que este
 * arquivo prova, contra o `baseline.sql` aplicado (install E update):
 *
 *  1. o padrão é `departments`, inclusive para a linha que já existia, e o CHECK recusa outro valor;
 *  2. a função cria token e vínculos numa transação, e uma recusa NÃO deixa token pela metade;
 *  3. a sessão do `admin` continua criando e revogando token, mas NÃO grava `department_scope` nem vínculo (só o servidor);
 *  4. quem não é `admin` não lê os vínculos;
 *  5. `anon` e `authenticated` não executam a função (as DUAS origens do EXECUTE: PUBLIC e o default privilege do `anon`);
 *  6. a FK composta recusa vínculo de outra organização, e o cascade limpa os vínculos.
 */

const u = (n: number): string => `25200000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const ORG = u(1);
const OUTRA_ORG = u(2);
const ADMIN = u(10);
const AGENTE = u(11);
const DONO_OUTRA = u(12);
const DEP_A = u(20);
const DEP_B = u(21);
const DEP_OUTRA_ORG = u(22);
const TOKEN_ANTIGO = u(30);

const HASH = "decode('aa', 'hex')";

/** Roda o script e devolve o texto do erro (ou "" se não falhou). */
function erro(script: string): string {
  try {
    sql(script);
    return "";
  } catch (err) {
    const e = err as { stderr?: string; message?: string };
    return `${e.stderr ?? ""}${e.message ?? ""}`;
  }
}

const comoServidor = (corpo: string): string => `set role service_role; ${corpo}`;
const comoSessao = (user: string, corpo: string): string =>
  `set role authenticated; select set_config('request.jwt.claims', '{"sub":"${user}"}', false); ${corpo}`;

function criar(nome: string, escopo: string, deps: string[], org = ORG, dono = ADMIN): string {
  const arr = deps.length ? `array[${deps.map((d) => `'${d}'::uuid`).join(",")}]` : "null::uuid[]";
  return `select public.fn_criar_api_token('${org}', '${dono}', '${nome}', 'pre-${nome}', ${HASH}, '["mcp:read"]'::jsonb, null, '${escopo}', ${arr});`;
}

const contar = (q: string): number => Number(sql(q).split("\n").pop());

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${ADMIN}', 'admin-0252@invariant.test'), ('${AGENTE}', 'agente-0252@invariant.test'),
      ('${DONO_OUTRA}', 'dono-0252@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG}', 'org-0252', 'Org 0252 LTDA', 'Org 0252'),
      ('${OUTRA_ORG}', 'outra-0252', 'Outra 0252 LTDA', 'Outra 0252') on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${AGENTE}', '${ORG}', 'agent', now()),
      ('${DONO_OUTRA}', '${OUTRA_ORG}', 'admin', now()) on conflict do nothing;
    insert into public.departments (id, organization_id, name) values
      ('${DEP_A}', '${ORG}', 'Setor A'), ('${DEP_B}', '${ORG}', 'Setor B'),
      ('${DEP_OUTRA_ORG}', '${OUTRA_ORG}', 'Setor da outra') on conflict do nothing;
    -- Token "que já existia": inserido SEM citar a coluna nova, como uma linha antiga do clone.
    insert into public.api_tokens (id, organization_id, created_by, name, prefix, token_hash)
      values ('${TOKEN_ANTIGO}', '${ORG}', '${ADMIN}', 'antigo-0252', 'antigo-0252', ${HASH}) on conflict do nothing;
  `);
});

describe("padrão e CHECK", () => {
  it("a linha que já existia fica `departments` (Q-1)", () => {
    expect(sql(`select department_scope from public.api_tokens where id = '${TOKEN_ANTIGO}';`)).toBe("departments");
  });

  it("o CHECK recusa outro valor", () => {
    const e = erro(`update public.api_tokens set department_scope = 'tudo' where id = '${TOKEN_ANTIGO}';`);
    expect(e).toContain("api_tokens_department_scope_check");
  });
});

describe("fn_criar_api_token", () => {
  it("cria o token e os vínculos, e colapsa setor repetido", () => {
    sql(comoServidor(criar("dois-setores", "departments", [DEP_A, DEP_B, DEP_A])));
    expect(
      contar(`select count(*) from public.api_token_departments d join public.api_tokens t on t.id = d.api_token_id where t.name = 'dois-setores';`),
    ).toBe(2);
  });

  it("empresa inteira, sem setor, é aceita", () => {
    sql(comoServidor(criar("empresa-inteira", "organization", [])));
    expect(sql(`select department_scope from public.api_tokens where name = 'empresa-inteira';`)).toBe("organization");
  });

  it("empresa inteira COM setor é recusada (22023) e não deixa token", () => {
    const e = erro(comoServidor(criar("org-com-setor", "organization", [DEP_A])));
    expect(e).toContain("empresa inteira não leva departamento");
    expect(contar(`select count(*) from public.api_tokens where name = 'org-com-setor';`)).toBe(0);
  });

  it("setor de OUTRA organização é recusado e não deixa token pela metade", () => {
    const e = erro(comoServidor(criar("setor-alheio", "departments", [DEP_A, DEP_OUTRA_ORG])));
    expect(e).toContain("violates foreign key constraint");
    expect(contar(`select count(*) from public.api_tokens where name = 'setor-alheio';`)).toBe(0);
    expect(
      contar(`select count(*) from public.api_token_departments d where d.department_id = '${DEP_A}' and d.api_token_id not in (select id from public.api_tokens);`),
    ).toBe(0);
  });
});

describe("a sessão do admin", () => {
  it("segue criando e revogando token, sem citar `department_scope`", () => {
    const e = erro(
      comoSessao(
        ADMIN,
        `insert into public.api_tokens (organization_id, created_by, name, prefix, token_hash, scopes)
           values ('${ORG}', '${ADMIN}', 'pela-sessao', 'pre-sessao', ${HASH}, '["mcp:read"]');
         update public.api_tokens set revoked_at = now(), revoked_by = '${ADMIN}' where name = 'pela-sessao';`,
      ),
    );
    expect(e).toBe("");
    expect(sql(`select department_scope, (revoked_at is not null)::text from public.api_tokens where name = 'pela-sessao';`)).toBe(
      "departments|true",
    );
  });

  it("NÃO grava `department_scope`: nem no insert, nem no update", () => {
    const ins = erro(
      comoSessao(
        ADMIN,
        `insert into public.api_tokens (organization_id, created_by, name, prefix, token_hash, department_scope)
           values ('${ORG}', '${ADMIN}', 'escopo-na-mao', 'pre-mao', ${HASH}, 'organization');`,
      ),
    );
    expect(ins).toContain("permission denied");
    const upd = erro(comoSessao(ADMIN, `update public.api_tokens set department_scope = 'organization' where id = '${TOKEN_ANTIGO}';`));
    expect(upd).toContain("permission denied");
    expect(sql(`select department_scope from public.api_tokens where id = '${TOKEN_ANTIGO}';`)).toBe("departments");
  });

  it("lê os vínculos, mas NÃO grava nem apaga", () => {
    sql(comoServidor(criar("com-vinculo", "departments", [DEP_A])));
    expect(
      contar(comoSessao(ADMIN, `select count(*) from public.api_token_departments d join public.api_tokens t on t.id = d.api_token_id where t.name = 'com-vinculo';`)),
    ).toBe(1);
    const alvo = sql(`select id from public.api_tokens where name = 'com-vinculo';`);
    expect(
      erro(comoSessao(ADMIN, `insert into public.api_token_departments (organization_id, api_token_id, department_id) values ('${ORG}', '${alvo}', '${DEP_B}');`)),
    ).toContain("permission denied");
    expect(erro(comoSessao(ADMIN, `delete from public.api_token_departments where api_token_id = '${alvo}';`))).toContain("permission denied");
    expect(erro(comoSessao(ADMIN, `update public.api_token_departments set department_id = '${DEP_B}' where api_token_id = '${alvo}';`))).toContain(
      "permission denied",
    );
  });

  it("quem NÃO é admin não lê os vínculos", () => {
    expect(contar(comoSessao(AGENTE, `select count(*) from public.api_token_departments;`))).toBe(0);
  });

  it("o admin de OUTRA organização não os lê", () => {
    expect(contar(comoSessao(DONO_OUTRA, `select count(*) from public.api_token_departments where organization_id = '${ORG}';`))).toBe(0);
  });
});

describe("EXECUTE da função", () => {
  const ASSINATURA = "public.fn_criar_api_token(uuid, uuid, text, text, bytea, jsonb, timestamptz, text, uuid[])";

  it("só o service_role executa: anon, authenticated e PUBLIC não", () => {
    const linha = (papel: string): string => sql(`select has_function_privilege('${papel}', '${ASSINATURA}', 'execute')::text;`);
    expect(linha("service_role")).toBe("true");
    expect(linha("anon")).toBe("false");
    expect(linha("authenticated")).toBe("false");
    // PUBLIC: nenhuma entrada em proacl para o papel 0.
    expect(
      sql(`select count(*) from pg_proc p, aclexplode(p.proacl) a where p.oid = '${ASSINATURA}'::regprocedure and a.grantee = 0;`),
    ).toBe("0");
  });

  it("a sessão do admin não consegue chamá-la", () => {
    expect(erro(comoSessao(ADMIN, criar("pela-funcao", "departments", [])))).toContain("permission denied");
  });
});

describe("FK composta e cascade", () => {
  it("vínculo com a organização de um lado e o token de outra é recusado", () => {
    const tok = sql(`select id from public.api_tokens where name = 'com-vinculo';`);
    const e = erro(`insert into public.api_token_departments (organization_id, api_token_id, department_id) values ('${OUTRA_ORG}', '${tok}', '${DEP_OUTRA_ORG}');`);
    expect(e).toContain("violates foreign key constraint");
  });

  it("apagar o setor remove o vínculo, e apagar o token também", () => {
    sql(comoServidor(criar("para-cascata", "departments", [DEP_B])));
    const tok = sql(`select id from public.api_tokens where name = 'para-cascata';`);
    sql(`delete from public.api_tokens where id = '${tok}';`);
    expect(contar(`select count(*) from public.api_token_departments where api_token_id = '${tok}';`)).toBe(0);

    sql(comoServidor(criar("para-cascata-2", "departments", [DEP_B])));
    const tok2 = sql(`select id from public.api_tokens where name = 'para-cascata-2';`);
    sql(`delete from public.departments where id = '${DEP_B}';`);
    expect(contar(`select count(*) from public.api_token_departments where api_token_id = '${tok2}';`)).toBe(0);
    // O token sobrevive ao setor apagado: o alcance cai para "só o sem setor", nunca para a empresa inteira.
    expect(sql(`select department_scope from public.api_tokens where id = '${tok2}';`)).toBe("departments");
  });
});
