import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql, writeCountAs } from "./gov-helpers";

/**
 * A REGRA POR UNIDADE E POR FUNIL NO BANCO (spec 263, PR4b, migration 0262): CA-1, CA-2, CA-3, CA-10 e Q-2/Q-3/Q-4/Q-5/Q-8.
 *
 * Uma organização com duas unidades (Conesul, Montanes), um departamento e um funil em cada, mais um funil SEM departamento
 * (dado antigo) e um funil de departamento SEM unidade (dado antigo). Cards e conversas em cada um.
 *
 *  OFF (o padrão: `unit_access` ausente) — cada pessoa vê o que via antes desta migration (CA-10).
 *  ON  — admin vê tudo; gerente só as unidades dele (mais o dado sem unidade); atendente e viewer só os funis liberados;
 *        dono de card em funil sem acesso NÃO o vê (Q-8); escrita do gerente exige o funil visível.
 *  Volta a OFF — tudo como antes: o interruptor é reversível e não deixa resíduo.
 *
 * Namespace `0262aaaa`: os arquivos rodam em paralelo no mesmo container.
 */
const ORG = "0262aaaa-0000-4000-8000-000000000001";
const U = (n: number) => `0262aaaa-1111-4000-8000-00000000000${n}`;
const ADMIN = U(1), GER_CONESUL = U(2), GER_SEM_UNIDADE = U(3), AG_COM = U(4), AG_SEM = U(5), VW_COM = U(6), VW_SEM = U(7);
const UNIT_CON = "0262aaaa-6666-4000-8000-000000000001";
const UNIT_MON = "0262aaaa-6666-4000-8000-000000000002";
const D_CON = "0262aaaa-4444-4000-8000-000000000001";
const D_MON = "0262aaaa-4444-4000-8000-000000000002";
const D_SEM_UNIDADE = "0262aaaa-4444-4000-8000-000000000003";
const P_CON = "0262aaaa-7777-4000-8000-000000000001";
const P_MON = "0262aaaa-7777-4000-8000-000000000002";
const P_LEGADO = "0262aaaa-7777-4000-8000-000000000003"; // sem departamento
const P_SEM_UNIDADE = "0262aaaa-7777-4000-8000-000000000004"; // departamento sem unidade
const L = (n: number) => `0262aaaa-8888-4000-8000-00000000000${n}`;
const LEAD_CON = L(1), LEAD_MON = L(2), LEAD_LEGADO = L(3), LEAD_SEM_UNIDADE = L(4), LEAD_DO_AG_SEM = L(5);
const CONV_CON = "0262aaaa-9999-4000-8000-000000000001";
const CONV_MON = "0262aaaa-9999-4000-8000-000000000002";
const CONV_SEM_SETOR = "0262aaaa-9999-4000-8000-000000000003";
const CONV_SEM_UNIDADE = "0262aaaa-9999-4000-8000-000000000004";

const leads = (quem: string, onde?: string) =>
  countAs(quem, `select count(*) from public.crm_leads where organization_id = '${ORG}'${onde ? ` and pipeline_id = '${onde}'` : ""}`);
// `slug like 'vpu-%'`: a organização nasce com um funil padrão (sem departamento) que não é do fixture.
const funis = (quem: string) => countAs(quem, `select count(*) from public.crm_pipelines where organization_id = '${ORG}' and slug like 'vpu-%'`);
const convs = (quem: string) => countAs(quem, `select count(*) from public.conversations where organization_id = '${ORG}'`);
const etapas = (quem: string) =>
  countAs(quem, `select count(*) from public.crm_stages where organization_id = '${ORG}' and pipeline_id in ('${P_CON}', '${P_MON}', '${P_LEGADO}', '${P_SEM_UNIDADE}')`);

function ligar(on: boolean): void {
  sql(on
    ? `update public.organizations set settings = jsonb_set(coalesce(settings,'{}'::jsonb), '{unit_access}', '{"enabled": true}'::jsonb) where id = '${ORG}'`
    : `update public.organizations set settings = coalesce(settings,'{}'::jsonb) - 'unit_access' where id = '${ORG}'`);
}

beforeAll(() => {
  const usuarios = [[ADMIN, "admin"], [GER_CONESUL, "manager"], [GER_SEM_UNIDADE, "manager"], [AG_COM, "agent"], [AG_SEM, "agent"], [VW_COM, "viewer"], [VW_SEM, "viewer"]] as const;
  sql(`
    insert into auth.users (id, email) values ${usuarios.map(([id], i) => `('${id}', 'vpu-${i}@invariant.test')`).join(", ")} on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings)
      values ('${ORG}', 'vpu-inv', 'Vis Unidade', 'Vis Unidade', '{"visibility_mode": "all"}'::jsonb) on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ${usuarios.map(([id, role]) => `('${id}', '${ORG}', '${role}', now())`).join(", ")} on conflict do nothing;
    insert into public.organization_units (id, organization_id, name) values ('${UNIT_CON}', '${ORG}', 'Conesul'), ('${UNIT_MON}', '${ORG}', 'Montanes') on conflict do nothing;
    insert into public.departments (id, organization_id, name, unit_id) values
      ('${D_CON}', '${ORG}', 'PI', '${UNIT_CON}'), ('${D_MON}', '${ORG}', 'Juridico', '${UNIT_MON}'), ('${D_SEM_UNIDADE}', '${ORG}', 'Solto', null) on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug, department_id) values
      ('${P_CON}', '${ORG}', 'Funil PI', 'vpu-pi', '${D_CON}'), ('${P_MON}', '${ORG}', 'Funil Juridico', 'vpu-jur', '${D_MON}'),
      ('${P_LEGADO}', '${ORG}', 'Funil antigo', 'vpu-antigo', null), ('${P_SEM_UNIDADE}', '${ORG}', 'Funil solto', 'vpu-solto', '${D_SEM_UNIDADE}') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ${[[P_CON, 1], [P_MON, 2], [P_LEGADO, 3], [P_SEM_UNIDADE, 4]].map(([p, n]) => `('0262aaaa-5555-4000-8000-00000000000${n}', '${ORG}', '${p}', 'Novo', 'novo', 1)`).join(", ")} on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, owner_user_id) values
      ('${LEAD_CON}', '${ORG}', '${P_CON}', '0262aaaa-5555-4000-8000-000000000001', 'Card PI', null),
      ('${LEAD_MON}', '${ORG}', '${P_MON}', '0262aaaa-5555-4000-8000-000000000002', 'Card Jur', null),
      ('${LEAD_LEGADO}', '${ORG}', '${P_LEGADO}', '0262aaaa-5555-4000-8000-000000000003', 'Card antigo', null),
      ('${LEAD_SEM_UNIDADE}', '${ORG}', '${P_SEM_UNIDADE}', '0262aaaa-5555-4000-8000-000000000004', 'Card solto', null),
      ('${LEAD_DO_AG_SEM}', '${ORG}', '${P_MON}', '0262aaaa-5555-4000-8000-000000000002', 'Card do agente sem acesso', '${AG_SEM}') on conflict do nothing;
    insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values
      ('${ORG}', '${P_CON}', '${AG_COM}'), ('${ORG}', '${P_CON}', '${VW_COM}') on conflict do nothing;
    insert into public.manager_units (organization_id, unit_id, user_id) values ('${ORG}', '${UNIT_CON}', '${GER_CONESUL}') on conflict do nothing;
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
      values ('0262aaaa-3333-4000-8000-000000000001', '${ORG}', 'vpu-canal', decode('00', 'hex')) on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name) values
      ${[1, 2, 3, 4].map((n) => `('0262aaaa-2222-4000-8000-00000000000${n}', '${ORG}', 'Cliente ${n}')`).join(", ")} on conflict do nothing;
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, department_id) values
      ('${CONV_CON}', '${ORG}', '0262aaaa-2222-4000-8000-000000000001', '0262aaaa-3333-4000-8000-000000000001', 'open', '${D_CON}'),
      ('${CONV_MON}', '${ORG}', '0262aaaa-2222-4000-8000-000000000002', '0262aaaa-3333-4000-8000-000000000001', 'open', '${D_MON}'),
      ('${CONV_SEM_SETOR}', '${ORG}', '0262aaaa-2222-4000-8000-000000000003', '0262aaaa-3333-4000-8000-000000000001', 'open', null),
      ('${CONV_SEM_UNIDADE}', '${ORG}', '0262aaaa-2222-4000-8000-000000000004', '0262aaaa-3333-4000-8000-000000000001', 'open', '${D_SEM_UNIDADE}') on conflict do nothing;
  `);
});

describe("0262 · interruptor DESLIGADO = o comportamento de hoje (CA-10)", () => {
  it("todo mundo vê todos os funis e etapas da organização", () => {
    for (const quem of [ADMIN, GER_CONESUL, GER_SEM_UNIDADE, AG_COM, AG_SEM, VW_COM, VW_SEM]) {
      expect(funis(quem), `funis de ${quem}`).toBe(4);
      expect(etapas(quem), `etapas de ${quem}`).toBe(4);
    }
  });

  it("gerente, viewer e (modo `all`) atendente veem todos os cards; todos veem todas as conversas que viam", () => {
    for (const quem of [ADMIN, GER_CONESUL, GER_SEM_UNIDADE, VW_COM, VW_SEM, AG_COM, AG_SEM]) expect(leads(quem), `cards de ${quem}`).toBe(5);
    for (const quem of [ADMIN, GER_CONESUL, GER_SEM_UNIDADE]) expect(convs(quem)).toBe(4);
  });

  it("o gerente escreve em card de qualquer funil, como hoje", () => {
    expect(writeCountAs(GER_CONESUL, `update public.crm_leads set title = 'Card Jur' where id = '${LEAD_MON}'`)).toBe(1);
  });
});

describe("0262 · interruptor LIGADO", () => {
  beforeAll(() => ligar(true));

  it("o admin vê tudo (CA-3)", () => {
    expect(funis(ADMIN)).toBe(4);
    expect(leads(ADMIN)).toBe(5);
    expect(convs(ADMIN)).toBe(4);
  });

  it("o gerente da Conesul vê o funil dele e o dado antigo (sem departamento, departamento sem unidade), e NÃO o da Montanes (CA-1, Q-2, Q-3)", () => {
    expect(funis(GER_CONESUL)).toBe(3);
    expect(leads(GER_CONESUL, P_MON)).toBe(0);
    expect(leads(GER_CONESUL, P_CON)).toBe(1);
    expect(leads(GER_CONESUL, P_LEGADO)).toBe(1);
    expect(leads(GER_CONESUL, P_SEM_UNIDADE)).toBe(1);
    expect(etapas(GER_CONESUL)).toBe(3);
  });

  it("o gerente só vê as conversas de departamento da unidade dele (D-4, 0285: sem setor ou de setor sem unidade, só o admin)", () => {
    expect(convs(GER_CONESUL)).toBe(1);
    expect(countAs(GER_CONESUL, `select count(*) from public.conversations where id = '${CONV_MON}'`)).toBe(0);
  });

  it("gerente SEM nenhuma unidade vê só o dado sem unidade, nunca o de unidade (Q-4)", () => {
    expect(funis(GER_SEM_UNIDADE)).toBe(2);
    expect(leads(GER_SEM_UNIDADE, P_CON)).toBe(0);
    expect(leads(GER_SEM_UNIDADE, P_MON)).toBe(0);
  });

  it("atendente e viewer COM acesso veem só o funil liberado; SEM acesso, nenhum (CA-2, Q-5)", () => {
    for (const quem of [AG_COM, VW_COM]) {
      expect(funis(quem)).toBe(1);
      expect(leads(quem)).toBe(1);
      expect(leads(quem, P_CON)).toBe(1);
    }
    for (const quem of [AG_SEM, VW_SEM]) {
      expect(funis(quem)).toBe(0);
      expect(leads(quem)).toBe(0);
    }
  });

  it("o dono de um card em funil sem acesso NÃO o vê (Q-8): o card segue com ele, só sai de vista", () => {
    expect(countAs(AG_SEM, `select count(*) from public.crm_leads where id = '${LEAD_DO_AG_SEM}'`)).toBe(0);
    expect(sql(`select owner_user_id::text from public.crm_leads where id = '${LEAD_DO_AG_SEM}'`)).toBe(AG_SEM);
  });

  it("os filhos do card acompanham o card (atividades)", () => {
    sql(`insert into public.crm_lead_activities (organization_id, lead_id, source_module, type) values ('${ORG}', '${LEAD_MON}', 'test', 'note') on conflict do nothing`);
    expect(countAs(GER_CONESUL, `select count(*) from public.crm_lead_activities where lead_id = '${LEAD_MON}'`)).toBe(0);
    expect(countAs(ADMIN, `select count(*) from public.crm_lead_activities where lead_id = '${LEAD_MON}'`)).toBe(1);
  });

  it("a escrita do gerente exige o funil visível: não mexe no card da Montanes, mexe no da Conesul", () => {
    expect(writeCountAs(GER_CONESUL, `update public.crm_leads set title = 'invadido' where id = '${LEAD_MON}'`)).toBe(0);
    expect(writeCountAs(GER_CONESUL, `update public.crm_leads set title = 'Card PI' where id = '${LEAD_CON}'`)).toBe(1);
    expect(writeCountAs(GER_CONESUL, `insert into public.crm_leads (organization_id, pipeline_id, stage_id, title) values ('${ORG}', '${P_MON}', '0262aaaa-5555-4000-8000-000000000002', 'novo na Montanes')`)).toBe(0);
  });

  it("o atendente sem acesso não cria card no funil que não vê", () => {
    expect(writeCountAs(AG_SEM, `insert into public.crm_leads (organization_id, pipeline_id, stage_id, title) values ('${ORG}', '${P_CON}', '0262aaaa-5555-4000-8000-000000000001', 'sem acesso')`)).toBe(0);
  });
});

describe("0262 · volta a DESLIGADO: sem resíduo", () => {
  beforeAll(() => ligar(false));
  it("tudo como antes", () => {
    for (const quem of [GER_CONESUL, GER_SEM_UNIDADE, AG_SEM, VW_SEM]) expect(funis(quem)).toBe(4);
    expect(leads(GER_SEM_UNIDADE)).toBe(5);
    expect(convs(GER_CONESUL)).toBe(4);
  });
});

describe("0262 · permissões das funções novas", () => {
  it("nenhuma é executável por anon nem por PUBLIC", () => {
    for (const assinatura of ["fn_unit_access_on(uuid)", "fn_can_view_pipeline(uuid,uuid)", "fn_can_view_lead(uuid,uuid,uuid)"]) {
      expect(
        sql(`select has_function_privilege('anon', 'public.${assinatura}', 'execute')::text || has_function_privilege('public', 'public.${assinatura}', 'execute')::text`),
        assinatura,
      ).toBe("falsefalse");
    }
  });
});
