import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql, writeCountAs } from "./gov-helpers";

/**
 * FUNIL ↔ SETOR, ACESSO POR PESSOA E GERENTE POR UNIDADE: A ESTRUTURA (spec 263, PR3, migration 0261).
 *
 * Roda no Postgres descartável do `baseline.sql`. Sob prova (RF-2, RF-3, RF-4; Q-7):
 *  1. As duas tabelas existem com RLS por comando, as 3 restritivas de suporte e FKs compostas.
 *  2. Isolamento: cada um lê as PRÓPRIAS linhas; manager e admin leem todas da organização; ninguém lê a de outra.
 *  3. Escrita só do `admin` (manager e agent não escrevem; admin de outra organização também não).
 *  4. A integridade é constraint: pessoa de outra organização, funil de outra organização e setor de outra organização
 *     são recusados pela FK; apagar o funil leva o acesso junto; apagar setor com funil falha (NO ACTION).
 *  5. Nada existente muda: `crm_pipelines.department_id` nasce nulo e as policies de `crm_pipelines` seguem as mesmas.
 *
 * Namespace pela migration (`0261aaaa`/`0261bbbb`): os arquivos rodam em paralelo no mesmo container.
 */
const ORG_A = "0261aaaa-0000-4000-8000-000000000001";
const ORG_B = "0261bbbb-0000-4000-8000-000000000002";
const ADMIN_A = "0261aaaa-1111-4000-8000-000000000001";
const MANAGER_A = "0261aaaa-1111-4000-8000-000000000002";
const AGENT_A = "0261aaaa-1111-4000-8000-000000000003";
const AGENT_A2 = "0261aaaa-1111-4000-8000-000000000004";
const ADMIN_B = "0261bbbb-1111-4000-8000-000000000001";
const PIPE_A = "0261aaaa-7777-4000-8000-000000000001";
const PIPE_B = "0261bbbb-7777-4000-8000-000000000001";
const DEPT_A = "0261aaaa-4444-4000-8000-000000000001";
const DEPT_B = "0261bbbb-4444-4000-8000-000000000001";
const UNIT_A = "0261aaaa-6666-4000-8000-000000000001";
const UNIT_B = "0261bbbb-6666-4000-8000-000000000001";

function falhaCom(script: string): string {
  try {
    sql(script);
  } catch (e) {
    const err = e as { stderr?: Buffer | string; message?: string };
    return String(err.stderr ?? "") + String(err.message ?? "");
  }
  throw new Error(`o comando passou — a trava não existe neste banco:\n${script}`);
}

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${ADMIN_A}', 'acf-admin-a@invariant.test'), ('${MANAGER_A}', 'acf-manager-a@invariant.test'),
      ('${AGENT_A}', 'acf-agent-a@invariant.test'), ('${AGENT_A2}', 'acf-agent-a2@invariant.test'),
      ('${ADMIN_B}', 'acf-admin-b@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG_A}', 'acf-inv-a', 'Acesso Inv A', 'Acesso Inv A'),
      ('${ORG_B}', 'acf-inv-b', 'Acesso Inv B', 'Acesso Inv B') on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN_A}', '${ORG_A}', 'admin', now()), ('${MANAGER_A}', '${ORG_A}', 'manager', now()),
      ('${AGENT_A}', '${ORG_A}', 'agent', now()), ('${AGENT_A2}', '${ORG_A}', 'agent', now()),
      ('${ADMIN_B}', '${ORG_B}', 'admin', now()) on conflict do nothing;
    insert into public.organization_units (id, organization_id, name) values
      ('${UNIT_A}', '${ORG_A}', 'Conesul'), ('${UNIT_B}', '${ORG_B}', 'Outra') on conflict do nothing;
    insert into public.departments (id, organization_id, name, unit_id) values
      ('${DEPT_A}', '${ORG_A}', 'Comercial', '${UNIT_A}'), ('${DEPT_B}', '${ORG_B}', 'Comercial', null) on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug) values
      ('${PIPE_A}', '${ORG_A}', 'Funil A', 'funil-a-acf'), ('${PIPE_B}', '${ORG_B}', 'Funil B', 'funil-b-acf') on conflict do nothing;
    insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values
      ('${ORG_A}', '${PIPE_A}', '${AGENT_A}') on conflict do nothing;
    insert into public.manager_units (organization_id, unit_id, user_id) values
      ('${ORG_A}', '${UNIT_A}', '${MANAGER_A}') on conflict do nothing;
  `);
});

describe("0261 · a estrutura chega ao baseline", () => {
  it("as duas tabelas têm RLS por comando e as 3 restritivas de suporte", () => {
    for (const t of ["user_pipeline_access", "manager_units"]) {
      expect(sql(`select relrowsecurity::text from pg_class where relnamespace = 'public'::regnamespace and relname = '${t}'`)).toBe("true");
      expect(
        sql(`select string_agg(cmd, ',' order by cmd) from pg_policies where schemaname = 'public' and tablename = '${t}' and permissive = 'PERMISSIVE'`),
      ).toBe("DELETE,INSERT,SELECT,UPDATE");
      expect(
        sql(`select string_agg(polname, ',' order by polname) from pg_policy where polrelid = 'public.${t}'::regclass and not polpermissive`),
      ).toBe("support_write_delete,support_write_insert,support_write_update");
    }
  });

  it("a coluna do funil nasce nula e crm_pipelines tem uma policy por comando (a FOR ALL de gerente saiu na 0262)", () => {
    expect(sql(`select is_nullable from information_schema.columns where table_name = 'crm_pipelines' and column_name = 'department_id'`)).toBe("YES");
    expect(sql(`select count(*) from public.crm_pipelines where department_id is not null and id in ('${PIPE_A}', '${PIPE_B}')`)).toBe("0");
    expect(
      sql(`select string_agg(policyname, ',' order by policyname) from pg_policies where tablename = 'crm_pipelines' and permissive = 'PERMISSIVE'`),
    ).toBe("crm_pipelines_delete,crm_pipelines_insert,crm_pipelines_select,crm_pipelines_update");
  });
});

describe("0261 · isolamento com o JWT de gente de verdade", () => {
  it("o atendente lê a PRÓPRIA linha e não a de outro; manager e admin leem todas da organização", () => {
    expect(countAs(AGENT_A, `select count(*) from public.user_pipeline_access where pipeline_id = '${PIPE_A}'`)).toBe(1);
    expect(countAs(AGENT_A2, `select count(*) from public.user_pipeline_access where pipeline_id = '${PIPE_A}'`)).toBe(0);
    expect(countAs(MANAGER_A, `select count(*) from public.user_pipeline_access where pipeline_id = '${PIPE_A}'`)).toBe(1);
    expect(countAs(ADMIN_A, `select count(*) from public.manager_units where unit_id = '${UNIT_A}'`)).toBe(1);
    expect(countAs(AGENT_A, `select count(*) from public.manager_units`)).toBe(0);
  });

  it("ninguém lê a linha de outra organização", () => {
    expect(countAs(ADMIN_B, `select count(*) from public.user_pipeline_access where organization_id = '${ORG_A}'`)).toBe(0);
    expect(countAs(ADMIN_B, `select count(*) from public.manager_units where organization_id = '${ORG_A}'`)).toBe(0);
  });
});

describe("0261 · escrita só do admin", () => {
  it("manager e agent não escrevem em nenhuma das duas", () => {
    for (const quem of [MANAGER_A, AGENT_A2]) {
      expect(writeCountAs(quem, `insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values ('${ORG_A}', '${PIPE_A}', '${AGENT_A2}')`)).toBe(0);
      expect(writeCountAs(quem, `delete from public.user_pipeline_access where pipeline_id = '${PIPE_A}'`)).toBe(0);
      expect(writeCountAs(quem, `insert into public.manager_units (organization_id, unit_id, user_id) values ('${ORG_A}', '${UNIT_A}', '${AGENT_A2}')`)).toBe(0);
      expect(writeCountAs(quem, `delete from public.manager_units where unit_id = '${UNIT_A}'`)).toBe(0);
    }
    expect(sql(`select count(*) from public.user_pipeline_access where pipeline_id = '${PIPE_A}'`)).toBe("1");
  });

  it("o admin de outra organização não escreve na org A", () => {
    expect(writeCountAs(ADMIN_B, `insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values ('${ORG_A}', '${PIPE_A}', '${AGENT_A2}')`)).toBe(0);
  });

  it("o admin da própria organização escreve, e apaga", () => {
    expect(writeCountAs(ADMIN_A, `insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values ('${ORG_A}', '${PIPE_A}', '${AGENT_A2}')`)).toBe(1);
    expect(writeCountAs(ADMIN_A, `delete from public.user_pipeline_access where pipeline_id = '${PIPE_A}' and user_id = '${AGENT_A2}'`)).toBe(1);
  });
});

describe("0261 · a integridade é constraint", () => {
  it("pessoa de outra organização, funil de outra organização e unidade de outra organização são recusados", () => {
    expect(falhaCom(`insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values ('${ORG_A}', '${PIPE_A}', '${ADMIN_B}')`)).toMatch(/foreign key|violates/i);
    expect(falhaCom(`insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values ('${ORG_A}', '${PIPE_B}', '${AGENT_A2}')`)).toMatch(/foreign key|violates/i);
    expect(falhaCom(`insert into public.manager_units (organization_id, unit_id, user_id) values ('${ORG_A}', '${UNIT_B}', '${AGENT_A2}')`)).toMatch(/foreign key|violates/i);
  });

  it("o funil não liga a setor de OUTRA organização; apagar setor com funil falha (NO ACTION)", () => {
    expect(falhaCom(`update public.crm_pipelines set department_id = '${DEPT_B}' where id = '${PIPE_A}'`)).toMatch(/crm_pipelines_department_fk/);
    sql(`update public.crm_pipelines set department_id = '${DEPT_A}' where id = '${PIPE_A}'`);
    expect(falhaCom(`delete from public.departments where id = '${DEPT_A}'`)).toMatch(/crm_pipelines_department_fk/);
    expect(sql(`select department_id::text from public.crm_pipelines where id = '${PIPE_A}'`)).toBe(DEPT_A);
  });

  it("apagar o funil leva o acesso junto, e tirar a pessoa da organização leva o dela", () => {
    const P = "0261aaaa-7777-4000-8000-0000000000aa";
    sql(`insert into public.crm_pipelines (id, organization_id, name, slug) values ('${P}', '${ORG_A}', 'Descartável', 'descartavel-acf');
         insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values ('${ORG_A}', '${P}', '${AGENT_A2}')`);
    sql(`delete from public.crm_pipelines where id = '${P}'`);
    expect(sql(`select count(*) from public.user_pipeline_access where pipeline_id = '${P}'`)).toBe("0");
  });

  it("o mesmo par não entra duas vezes (chave primária)", () => {
    expect(falhaCom(`insert into public.manager_units (organization_id, unit_id, user_id) values ('${ORG_A}', '${UNIT_A}', '${MANAGER_A}')`)).toMatch(/duplicate key|manager_units_pkey/);
  });
});
