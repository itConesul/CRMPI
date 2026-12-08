import { beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql } from "./gov-helpers";

/**
 * CRIAR FUNIL COM O INTERRUPTOR DE UNIDADE LIGADO (revisão do #272, item 1).
 *
 * `POST /api/v1/pipelines` faz `insert(...).select("id")`, isto é, INSERT … RETURNING. O RETURNING confere a linha NOVA
 * contra a policy de SELECT, e `crm_pipelines_select` chamava `fn_can_view_pipeline(org, id)`, que é `stable` e RELÊ
 * `crm_pipelines` pelo `id`: a função não enxerga a linha inserida pelo próprio comando, o ramo do gerente cai no
 * `coalesce(..., false)` e o insert é recusado. Com o interruptor DESLIGADO o ramo nem roda, por isso só aparece LIGADO.
 *
 * Roda no Postgres descartável do `baseline.sql`. Namespace `0262dddd`.
 */
const ORG = "0262dddd-0000-4000-8000-000000000001";
const ADMIN = "0262dddd-1111-4000-8000-000000000001";
const GERENTE = "0262dddd-1111-4000-8000-000000000002";
const UNIT_DELE = "0262dddd-6666-4000-8000-000000000001";
const UNIT_OUTRA = "0262dddd-6666-4000-8000-000000000002";
const DEPT_DELE = "0262dddd-4444-4000-8000-000000000001";
const DEPT_OUTRA = "0262dddd-4444-4000-8000-000000000002";

/**
 * O helper `writeCountAs` do repositório acrescenta `returning 1`, que NÃO exige SELECT em coluna nenhuma e por isso não
 * dispara a policy de SELECT contra a linha nova. A rota faz `returning id`: é isso que se reproduz aqui.
 */
function inserirComoRetornandoId(userId: string, dml: string): number {
  try {
    const out = sql(`
      set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);
      with w as (${dml} returning id) select count(*) from w;
    `);
    return Number(lastLine(out));
  } catch (err) {
    const stderr = (err as { stderr?: Buffer | string }).stderr ?? "";
    if (String(stderr).includes("row-level security")) return 0;
    throw err;
  }
}

let n = 0;
const criar = (quem: string, department: string | null) => {
  n += 1;
  return inserirComoRetornandoId(
    quem,
    `insert into public.crm_pipelines (organization_id, name, slug, department_id)
     values ('${ORG}', 'Funil ${n}', 'funil-0262d-${n}', ${department ? `'${department}'` : "null"})`,
  );
};

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${ADMIN}', 'cf-admin@invariant.test'), ('${GERENTE}', 'cf-gerente@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'cf-inv', 'CF Inv', 'CF Inv', '{"unit_access": {"enabled": true}}'::jsonb) on conflict do nothing;
    update public.organizations set settings = jsonb_set(coalesce(settings,'{}'::jsonb), '{unit_access}', '{"enabled": true}'::jsonb) where id = '${ORG}';
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${GERENTE}', '${ORG}', 'manager', now()) on conflict do nothing;
    insert into public.organization_units (id, organization_id, name) values
      ('${UNIT_DELE}', '${ORG}', 'Dele'), ('${UNIT_OUTRA}', '${ORG}', 'Outra') on conflict do nothing;
    insert into public.departments (id, organization_id, name, unit_id) values
      ('${DEPT_DELE}', '${ORG}', 'Comercial', '${UNIT_DELE}'), ('${DEPT_OUTRA}', '${ORG}', 'Suporte', '${UNIT_OUTRA}') on conflict do nothing;
    insert into public.manager_units (organization_id, unit_id, user_id, granted_by)
      values ('${ORG}', '${UNIT_DELE}', '${GERENTE}', '${ADMIN}') on conflict do nothing;
  `);
});

describe("criar funil com o interruptor LIGADO (INSERT … RETURNING)", () => {
  it("o interruptor está mesmo ligado neste banco", () => {
    expect(sql(`select public.fn_unit_access_on('${ORG}');`)).toMatch(/^t$/);
  });

  it("admin cria funil SEM departamento (o returning id passa pela policy de SELECT)", () => {
    expect(criar(ADMIN, null)).toBe(1);
  });

  it("admin cria funil num departamento de unidade qualquer", () => {
    expect(criar(ADMIN, DEPT_DELE)).toBe(1);
    expect(criar(ADMIN, DEPT_OUTRA)).toBe(1);
  });

  // Q-7 (decisão do dono, 05-revisao.md): com o interruptor ligado só o admin escreve em funil; o gerente lê.
  it("gerente NÃO cria funil, nem na própria unidade", () => {
    expect(criar(GERENTE, null)).toBe(0);
    expect(criar(GERENTE, DEPT_DELE)).toBe(0);
    expect(criar(GERENTE, DEPT_OUTRA)).toBe(0);
  });

  it("gerente NÃO edita nem apaga funil que enxerga (inclui trocar o department_id)", () => {
    const id = "0262dddd-7777-4000-8000-000000000001";
    sql(`insert into public.crm_pipelines (id, organization_id, name, slug, department_id)
         values ('${id}', '${ORG}', 'Do gerente', 'funil-0262d-q7', '${DEPT_DELE}') on conflict do nothing;`);
    const como = (dml: string) => inserirComoRetornandoId(GERENTE, dml);
    expect(como(`update public.crm_pipelines set name = 'x' where id = '${id}'`)).toBe(0);
    expect(como(`update public.crm_pipelines set department_id = '${DEPT_OUTRA}' where id = '${id}'`)).toBe(0);
    expect(como(`delete from public.crm_pipelines where id = '${id}'`)).toBe(0);
    expect(sql(`select count(*) from public.crm_pipelines where id = '${id}' and name = 'Do gerente' and department_id = '${DEPT_DELE}';`)).toMatch(/^1$/);
  });

  it("etapa de funil: gerente NÃO cria, edita nem apaga com a chave ligada; admin sim", () => {
    const pipe = "0262dddd-7777-4000-8000-000000000002";
    const etapa = "0262dddd-8888-4000-8000-000000000001";
    sql(`insert into public.crm_pipelines (id, organization_id, name, slug, department_id)
         values ('${pipe}', '${ORG}', 'Com etapas', 'funil-0262d-etapas', '${DEPT_DELE}') on conflict do nothing;
         insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position)
         values ('${etapa}', '${ORG}', '${pipe}', 'Novo', 'novo', 1) on conflict do nothing;`);
    const como = (u: string, dml: string) => inserirComoRetornandoId(u, dml);
    const ins = (u: string, slug: string) =>
      como(u, `insert into public.crm_stages (organization_id, pipeline_id, name, slug, position) values ('${ORG}', '${pipe}', 'X', '${slug}', 9)`);
    expect(ins(GERENTE, "g1")).toBe(0);
    expect(como(GERENTE, `update public.crm_stages set name = 'y' where id = '${etapa}'`)).toBe(0);
    expect(como(GERENTE, `delete from public.crm_stages where id = '${etapa}'`)).toBe(0);
    expect(ins(ADMIN, "a1")).toBe(1);
    expect(como(ADMIN, `update public.crm_stages set name = 'z' where id = '${etapa}'`)).toBe(1);
  });

  it("com o interruptor DESLIGADO o gerente segue criando funil, como antes", () => {
    sql(`update public.organizations set settings = '{}'::jsonb where id = '${ORG}';`);
    try {
      expect(criar(GERENTE, null)).toBe(1);
    } finally {
      sql(`update public.organizations set settings = '{"unit_access": {"enabled": true}}'::jsonb where id = '${ORG}';`);
    }
  });
});
