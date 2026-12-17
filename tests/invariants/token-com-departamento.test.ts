import { beforeAll, describe, expect, it } from "vitest";

import { countAs, lastLine, sql, writeCountAs } from "./gov-helpers";

/**
 * O TOKEN DE API TEM ALCANCE POR DEPARTAMENTO (#67, T3.6, CA-9, migration 0252).
 *
 * Lê o Postgres que nasce do `supabase/baseline.sql` em install + update. O que está sob prova:
 *  1. token nasce restrito (`departments`), nunca "empresa inteira" por omissão;
 *  2. a SESSÃO do admin continua criando e revogando token, mas não escreve o alcance nem os vínculos;
 *  3. `fn_criar_api_token` só roda no servidor e não deixa token pela metade;
 *  4. vínculo entre organizações é recusado por constraint, e apagar token ou departamento apaga o vínculo.
 */
const ORG_A = "0252aaaa-0000-4000-8000-000000000001";
const ORG_B = "0252bbbb-0000-4000-8000-000000000002";
const ADMIN_A = "0252aaaa-1111-4000-8000-000000000001";
const AGENT_A = "0252aaaa-1111-4000-8000-000000000002";
const ADMIN_B = "0252bbbb-1111-4000-8000-000000000001";
const DEPT_A = "0252aaaa-4444-4000-8000-000000000001";
const DEPT_B = "0252bbbb-4444-4000-8000-000000000001";

function falhaCom(script: string): string {
  try {
    sql(script);
  } catch (e) {
    const err = e as { stderr?: Buffer | string; message?: string };
    return String(err.stderr ?? "") + String(err.message ?? "");
  }
  throw new Error(`o comando passou — a trava não existe neste banco:\n${script}`);
}

const como = (user: string, script: string): string =>
  `set role authenticated; select set_config('request.jwt.claims', '{"sub":"${user}"}', false); ${script}`;

const inserirToken = (prefixo: string, extraColuna = "", extraValor = ""): string =>
  `insert into public.api_tokens (organization_id, created_by, name, prefix, token_hash${extraColuna})
   values ('${ORG_A}', '${ADMIN_A}', '${prefixo}', '${prefixo}', '\\x00'::bytea${extraValor})`;

const criar = (prefixo: string, escopo: string, setores: string): string =>
  `select public.fn_criar_api_token('${ORG_A}', '${ADMIN_A}', '${prefixo}', '${prefixo}', '\\x00'::bytea,
     '["mcp:read"]'::jsonb, null, '${escopo}', ${setores})`;

const tokens = (prefixo: string): string =>
  sql(`select count(*) from public.api_tokens where organization_id = '${ORG_A}' and prefix = '${prefixo}'`);

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${ADMIN_A}', 'tok-admin-a@invariant.test'),
      ('${AGENT_A}', 'tok-agent-a@invariant.test'),
      ('${ADMIN_B}', 'tok-admin-b@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG_A}', 'tok-inv-a', 'Token Inv A', 'Tok A'),
      ('${ORG_B}', 'tok-inv-b', 'Token Inv B', 'Tok B') on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN_A}', '${ORG_A}', 'admin', now()),
      ('${AGENT_A}', '${ORG_A}', 'agent', now()),
      ('${ADMIN_B}', '${ORG_B}', 'admin', now()) on conflict do nothing;
    insert into public.departments (id, organization_id, name) values
      ('${DEPT_A}', '${ORG_A}', 'Comercial'),
      ('${DEPT_B}', '${ORG_B}', 'Comercial') on conflict do nothing;
  `);
});

describe("0252 · o alcance do token", () => {
  it("token criado sem dizer o alcance nasce restrito, e valor fora do vocabulário é recusado", () => {
    sql(inserirToken("t-padrao"));
    expect(sql(`select department_scope from public.api_tokens where prefix = 't-padrao'`)).toBe("departments");
    expect(falhaCom(inserirToken("t-invalido", ", department_scope", ", 'tudo'"))).toMatch(/check constraint/);
  });

  it("a sessão do admin cria e revoga token como hoje", () => {
    expect(writeCountAs(ADMIN_A, inserirToken("t-sessao"))).toBe(1);
    expect(
      writeCountAs(ADMIN_A, `update public.api_tokens set revoked_at = now(), revoked_by = '${ADMIN_A}', updated_at = now() where prefix = 't-sessao'`),
    ).toBe(1);
  });

  it("a sessão do admin NÃO escreve department_scope, nem criando nem alterando", () => {
    expect(falhaCom(como(ADMIN_A, inserirToken("t-amplo", ", department_scope", ", 'organization'")))).toMatch(/permission denied/);
    expect(falhaCom(como(ADMIN_A, `update public.api_tokens set department_scope = 'organization' where prefix = 't-padrao'`))).toMatch(/permission denied/);
    expect(sql(`select department_scope from public.api_tokens where prefix = 't-padrao'`)).toBe("departments");
  });

  it("anon e authenticated não executam a função de criação", () => {
    for (const papel of ["anon", "authenticated"]) {
      expect(falhaCom(`set role ${papel}; ${criar(`t-${papel}`, "organization", "'{}'::uuid[]")}`)).toMatch(/permission denied/);
    }
  });

  it("o servidor cria token e vínculos juntos; setor repetido vira um vínculo só", () => {
    const id = lastLine(sql(`set role service_role; ${criar("t-setor", "departments", `array['${DEPT_A}','${DEPT_A}']::uuid[]`)}`));
    expect(sql(`select count(*) from public.api_token_departments where api_token_id = '${id}'`)).toBe("1");
  });

  it("setor de outra organização é recusado e não sobra token", () => {
    expect(falhaCom(`set role service_role; ${criar("t-cruzado", "departments", `array['${DEPT_B}']::uuid[]`)}`)).toMatch(/foreign key/);
    expect(tokens("t-cruzado")).toBe("0");
  });

  it("empresa inteira com departamento é recusada e não sobra token", () => {
    expect(falhaCom(`set role service_role; ${criar("t-misto", "organization", `array['${DEPT_A}']::uuid[]`)}`)).toMatch(/não leva departamento/);
    expect(tokens("t-misto")).toBe("0");
  });

  it("o vínculo: só o admin da própria organização lê, e ninguém escreve pela sessão", () => {
    const conta = `select count(*) from public.api_token_departments where organization_id = '${ORG_A}'`;
    expect(countAs(ADMIN_A, conta)).toBeGreaterThan(0);
    expect(countAs(AGENT_A, conta)).toBe(0);
    expect(countAs(ADMIN_B, conta)).toBe(0);
    expect(falhaCom(como(ADMIN_A, `delete from public.api_token_departments where organization_id = '${ORG_A}'`))).toMatch(/permission denied/);
    expect(
      falhaCom(como(ADMIN_A, `insert into public.api_token_departments select '${ORG_A}', id, '${DEPT_A}' from public.api_tokens where prefix = 't-padrao'`)),
    ).toMatch(/permission denied/);
  });

  it("apagar o departamento tira o vínculo e o token segue restrito; apagar o token também limpa", () => {
    const setor = "0252aaaa-4444-4000-8000-000000000009";
    sql(`insert into public.departments (id, organization_id, name) values ('${setor}', '${ORG_A}', 'Temporário')`);
    const id = lastLine(sql(criar("t-cascata", "departments", `array['${setor}','${DEPT_A}']::uuid[]`)));
    const vinculos = (): string => sql(`select count(*) from public.api_token_departments where api_token_id = '${id}'`);
    sql(`delete from public.departments where id = '${setor}'`);
    expect(vinculos()).toBe("1");
    expect(sql(`select department_scope from public.api_tokens where id = '${id}'`)).toBe("departments");
    sql(`delete from public.api_tokens where id = '${id}'`);
    expect(vinculos()).toBe("0");
  });
});
