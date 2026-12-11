import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * O FUNIL DE ENTRADA DO NÚMERO É CONSTRAINT (spec 263, PR6, migration 0264; CA-7). O funil É do departamento do número, a
 * etapa É do funil, e entrada exige departamento. Namespace `0264aaaa`.
 */
const ORG = "0264aaaa-0000-4000-8000-000000000001";
const D1 = "0264aaaa-4444-4000-8000-000000000001";
const D2 = "0264aaaa-4444-4000-8000-000000000002";
const P1 = "0264aaaa-7777-4000-8000-000000000001";
const P2 = "0264aaaa-7777-4000-8000-000000000002";
const E1 = "0264aaaa-5555-4000-8000-000000000001";
const E2 = "0264aaaa-5555-4000-8000-000000000002";
const CANAL = "0264aaaa-3333-4000-8000-000000000001";
const CANAL_SEM = "0264aaaa-3333-4000-8000-000000000002";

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
    insert into public.organizations (id, slug, legal_name, display_name) values ('${ORG}', 'ent-inv', 'Entrada Inv', 'Entrada Inv') on conflict do nothing;
    insert into public.departments (id, organization_id, name) values ('${D1}', '${ORG}', 'PI'), ('${D2}', '${ORG}', 'Jur') on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug, department_id) values
      ('${P1}', '${ORG}', 'F PI', 'ent-pi', '${D1}'), ('${P2}', '${ORG}', 'F Jur', 'ent-jur', '${D2}') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${E1}', '${ORG}', '${P1}', 'Novo', 'novo', 1), ('${E2}', '${ORG}', '${P2}', 'Novo', 'novo', 1) on conflict do nothing;
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted, department_id) values
      ('${CANAL}', '${ORG}', 'ent-canal', decode('00', 'hex'), '${D1}'),
      ('${CANAL_SEM}', '${ORG}', 'ent-canal-sem', decode('00', 'hex'), null) on conflict do nothing;
  `);
});

describe("0264 · a entrada do número", () => {
  it("o funil do departamento do número é aceito, com ou sem etapa", () => {
    sql(`update public.channel_sessions set entry_pipeline_id = '${P1}' where id = '${CANAL}'`);
    sql(`update public.channel_sessions set entry_stage_id = '${E1}' where id = '${CANAL}'`);
    expect(sql(`select entry_pipeline_id::text || '/' || entry_stage_id::text from public.channel_sessions where id = '${CANAL}'`)).toBe(`${P1}/${E1}`);
  });

  it("funil de OUTRO departamento é recusado pela FK (CA-7)", () => {
    expect(falhaCom(`update public.channel_sessions set entry_pipeline_id = '${P2}', entry_stage_id = null where id = '${CANAL}'`)).toMatch(/channel_sessions_entry_pipeline_fk/);
  });

  it("número SEM departamento não aceita entrada (o CHECK), nem com funil de qualquer setor", () => {
    expect(falhaCom(`update public.channel_sessions set entry_pipeline_id = '${P1}' where id = '${CANAL_SEM}'`)).toMatch(/channel_sessions_entry_needs_department|channel_sessions_entry_pipeline_fk/);
  });

  it("a etapa tem de ser do funil de entrada", () => {
    expect(falhaCom(`update public.channel_sessions set entry_stage_id = '${E2}' where id = '${CANAL}'`)).toMatch(/channel_sessions_entry_stage_fk/);
  });

  it("trocar o departamento do número com entrada configurada é recusado (a entrada deixaria de ser do departamento)", () => {
    expect(falhaCom(`update public.channel_sessions set department_id = '${D2}' where id = '${CANAL}'`)).toMatch(/channel_sessions_entry_pipeline_fk/);
  });

  it("funil e etapa que são entrada de um número não se apagam (NO ACTION)", () => {
    expect(falhaCom(`delete from public.crm_stages where id = '${E1}'`)).toMatch(/channel_sessions_entry_stage_fk|violates foreign key/);
    expect(falhaCom(`delete from public.crm_pipelines where id = '${P1}'`)).toMatch(/channel_sessions_entry|violates foreign key/);
  });

  it("sem entrada configurada nada muda (todo número já instalado)", () => {
    expect(sql(`select count(*) from public.channel_sessions where id = '${CANAL_SEM}' and entry_pipeline_id is null and entry_stage_id is null`)).toBe("1");
  });
});
