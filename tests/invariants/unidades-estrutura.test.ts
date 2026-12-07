import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql, writeCountAs } from "./gov-helpers";

/**
 * A UNIDADE CHEGA AO CLONE E NASCE COM OS DENTES CERTOS (spec 263, PR1, migration 0259).
 *
 * Lê o Postgres descartável que nasce do `supabase/baseline.sql` (`TEST_DB_CONTAINER`, via `scripts/test-db.sh`),
 * nunca o banco de dev: a migration é o caminho de quem já tem banco; o baseline é o destino de quem clona.
 *
 * Sob prova:
 *  1. A tabela existe com RLS por comando (nunca FOR ALL) e as 3 policies restritivas de suporte, que o laço do
 *     baseline não cria para tabela que nasce depois dele.
 *  2. Isolamento com o JWT de gente de verdade: o admin da org A lê a unidade dela e ZERO da org B; o agent lê
 *     mas não escreve; o admin de B não escreve com o `organization_id` de A.
 *  3. A integridade é CONSTRAINT: departamento só liga a unidade da MESMA organização; apagar unidade com
 *     departamento falha (NO ACTION); unidade vazia apaga; nome único sem diferenciar caixa.
 *  4. Nada existente muda: `departments.unit_id` nasce nulo e nenhuma policy de `departments` foi trocada.
 *
 * Namespace pela MIGRATION (`0259aaaa`/`0259bbbb`): os arquivos de invariante rodam em PARALELO no MESMO container.
 */
const ORG_A = "0259aaaa-0000-4000-8000-000000000001";
const ORG_B = "0259bbbb-0000-4000-8000-000000000002";
const ADMIN_A = "0259aaaa-1111-4000-8000-000000000001";
const AGENT_A = "0259aaaa-1111-4000-8000-000000000002";
const ADMIN_B = "0259bbbb-1111-4000-8000-000000000001";
const UNIT_A = "0259aaaa-6666-4000-8000-000000000001";
const UNIT_A_VAZIA = "0259aaaa-6666-4000-8000-000000000002";
const UNIT_B = "0259bbbb-6666-4000-8000-000000000001";
const DEPT_A = "0259aaaa-4444-4000-8000-000000000001";
const DEPT_B = "0259bbbb-4444-4000-8000-000000000001";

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

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${ADMIN_A}', 'uni-admin-a@invariant.test'),
      ('${AGENT_A}', 'uni-agent-a@invariant.test'),
      ('${ADMIN_B}', 'uni-admin-b@invariant.test')
      on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG_A}', 'uni-inv-a', 'Unidades Inv A', 'Uni Inv A'),
      ('${ORG_B}', 'uni-inv-b', 'Unidades Inv B', 'Uni Inv B')
      on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN_A}', '${ORG_A}', 'admin', now()),
      ('${AGENT_A}', '${ORG_A}', 'agent', now()),
      ('${ADMIN_B}', '${ORG_B}', 'admin', now())
      on conflict do nothing;
    insert into public.organization_units (id, organization_id, name) values
      ('${UNIT_A}', '${ORG_A}', 'Conesul PI'),
      ('${UNIT_A_VAZIA}', '${ORG_A}', 'Montanes'),
      ('${UNIT_B}', '${ORG_B}', 'Outra empresa')
      on conflict do nothing;
    insert into public.departments (id, organization_id, name, unit_id) values
      ('${DEPT_A}', '${ORG_A}', 'Comercial', '${UNIT_A}'),
      ('${DEPT_B}', '${ORG_B}', 'Comercial', null)
      on conflict do nothing;
  `);
});

describe("0259 · a unidade chega ao baseline que o clone recebe", () => {
  it("a tabela existe com RLS ligada e a coluna nasce nula e sem default", () => {
    expect(
      sql(`select relrowsecurity::text from pg_class
            where relnamespace = 'public'::regnamespace and relname = 'organization_units'`),
    ).toBe("true");
    expect(
      sql(`select is_nullable || '/' || coalesce(column_default, 'sem-default')
             from information_schema.columns
            where table_schema = 'public' and table_name = 'departments' and column_name = 'unit_id'`),
    ).toBe("YES/sem-default");
  });

  it("a RLS é por comando e a sessão de suporte não escreve (as 3 restritivas existem)", () => {
    expect(
      sql(`select string_agg(cmd, ',' order by cmd) from pg_policies
            where schemaname = 'public' and tablename = 'organization_units' and permissive = 'PERMISSIVE'`),
    ).toBe("DELETE,INSERT,SELECT,UPDATE");
    expect(
      sql(`select string_agg(polname, ',' order by polname) from pg_policy
            where polrelid = 'public.organization_units'::regclass and not polpermissive`),
    ).toBe("support_write_delete,support_write_insert,support_write_update");
  });

  it("a FK do departamento é composta, NO ACTION e validada", () => {
    expect(
      sql(`select confdeltype::text || '/' || convalidated::text || '/' || array_length(conkey, 1)::text
             from pg_constraint
            where conname = 'departments_unit_fk' and conrelid = 'public.departments'::regclass`),
    ).toBe("a/true/2");
  });

  it("nenhuma policy de `departments` mudou: continuam as 4 de sempre", () => {
    expect(
      sql(`select string_agg(policyname, ',' order by policyname) from pg_policies
            where schemaname = 'public' and tablename = 'departments' and permissive = 'PERMISSIVE'`),
    ).toBe("departments_delete,departments_insert,departments_select,departments_update");
  });
});

describe("0259 · isolamento entre organizações, com o JWT de gente de verdade", () => {
  it("o admin da org A lê as unidades dela e NÃO lê a da org B", () => {
    expect(countAs(ADMIN_A, `select count(*) from public.organization_units where id in ('${UNIT_A}', '${UNIT_A_VAZIA}')`)).toBe(2);
    expect(countAs(ADMIN_A, `select count(*) from public.organization_units where organization_id = '${ORG_B}'`)).toBe(0);
    expect(countAs(ADMIN_B, `select count(*) from public.organization_units where organization_id = '${ORG_A}'`)).toBe(0);
  });

  it("qualquer membro lê as unidades da própria organização (agent inclusive)", () => {
    expect(countAs(AGENT_A, `select count(*) from public.organization_units where id = '${UNIT_A}'`)).toBe(1);
  });

  it("o agent não escreve: não cria, não renomeia nem apaga unidade", () => {
    expect(writeCountAs(AGENT_A, `insert into public.organization_units (organization_id, name) values ('${ORG_A}', 'Do agent')`)).toBe(0);
    expect(writeCountAs(AGENT_A, `update public.organization_units set name = 'Hackeada' where id = '${UNIT_A}'`)).toBe(0);
    expect(writeCountAs(AGENT_A, `delete from public.organization_units where id = '${UNIT_A_VAZIA}'`)).toBe(0);
  });

  it("o admin de B não escreve na org A: nem com o organization_id de A (WITH CHECK), nem sobre a linha de A", () => {
    expect(writeCountAs(ADMIN_B, `insert into public.organization_units (organization_id, name) values ('${ORG_A}', 'Invasora')`)).toBe(0);
    expect(writeCountAs(ADMIN_B, `update public.organization_units set name = 'Hackeada' where id = '${UNIT_A}'`)).toBe(0);
    expect(writeCountAs(ADMIN_B, `delete from public.organization_units where id = '${UNIT_A_VAZIA}'`)).toBe(0);
  });

  it("o admin da própria organização escreve", () => {
    expect(
      writeCountAs(ADMIN_A, `update public.organization_units set name = 'Montanes Jurídico' where id = '${UNIT_A_VAZIA}'`),
    ).toBe(1);
  });
});

describe("0259 · a integridade é constraint, não teste", () => {
  it("o departamento não liga a unidade de OUTRA organização (FK composta)", () => {
    const erro = falhaCom(`update public.departments set unit_id = '${UNIT_B}' where id = '${DEPT_A}'`);
    expect(erro).toMatch(/departments_unit_fk/);
  });

  it("apagar unidade com departamento falha (NO ACTION) e o departamento fica", () => {
    const erro = falhaCom(`delete from public.organization_units where id = '${UNIT_A}'`);
    expect(erro).toMatch(/departments_unit_fk/);
    expect(sql(`select unit_id::text from public.departments where id = '${DEPT_A}'`)).toBe(UNIT_A);
  });

  it("unidade vazia apaga", () => {
    sql(`insert into public.organization_units (id, organization_id, name)
         values ('0259aaaa-6666-4000-8000-0000000000ff', '${ORG_A}', 'Descartável')`);
    sql(`delete from public.organization_units where id = '0259aaaa-6666-4000-8000-0000000000ff'`);
    expect(sql(`select count(*) from public.organization_units where id = '0259aaaa-6666-4000-8000-0000000000ff'`)).toBe("0");
  });

  it("o nome é único por organização sem diferenciar caixa nem espaços, e outra organização pode repetir", () => {
    expect(
      falhaCom(`insert into public.organization_units (organization_id, name) values ('${ORG_A}', '  conesul pi ')`),
    ).toMatch(/uq_organization_units_org_name/);
    sql(`insert into public.organization_units (organization_id, name) values ('${ORG_B}', 'Conesul PI') on conflict do nothing`);
    expect(sql(`select count(*) from public.organization_units where organization_id = '${ORG_B}' and name = 'Conesul PI'`)).toBe("1");
  });

  it("nome vazio ou com mais de 60 caracteres é recusado pelo CHECK", () => {
    expect(falhaCom(`insert into public.organization_units (organization_id, name) values ('${ORG_A}', '   ')`)).toMatch(/check/i);
    expect(
      falhaCom(`insert into public.organization_units (organization_id, name) values ('${ORG_A}', '${"x".repeat(61)}')`),
    ).toMatch(/check/i);
  });
});
