import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql, writeCountAs } from "./gov-helpers";

/**
 * O CONTATO POR ALCANCE NO BANCO (spec 263, PR5, migration 0263): CA-4, Q-6 e a porta "já existe" (RF-7, RF-8).
 *
 * Fixture: duas unidades; um contato só na Conesul (card), um só na Montanes (conversa), um COMPARTILHADO (card em cada),
 * um ÓRFÃO criado pelo atendente e um órfão criado por outro.
 *  OFF — todo membro vê todo contato (como hoje).
 *  ON  — gerente da Conesul: os da Conesul, o compartilhado, e os órfãos; NÃO o só da Montanes. Atendente com acesso à
 *        Conesul: o que tem vínculo visível, mais o órfão que ELE criou, nunca o órfão alheio (Q-6). `fn_contact_exists_by_document`
 *        responde só `exists`, para quem está fora do alcance também.
 * Namespace `0263aaaa`.
 */
const ORG = "0263aaaa-0000-4000-8000-000000000001";
const OUTRA = "0263bbbb-0000-4000-8000-000000000002";
const U = (n: number) => `0263aaaa-1111-4000-8000-00000000000${n}`;
const ADMIN = U(1), GER = U(2), AG = U(3), AG_SEM = U(4), ADMIN_OUTRA = "0263bbbb-1111-4000-8000-000000000001";
const UNIT_CON = "0263aaaa-6666-4000-8000-000000000001";
const UNIT_MON = "0263aaaa-6666-4000-8000-000000000002";
const D_CON = "0263aaaa-4444-4000-8000-000000000001";
const D_MON = "0263aaaa-4444-4000-8000-000000000002";
const P_CON = "0263aaaa-7777-4000-8000-000000000001";
const P_MON = "0263aaaa-7777-4000-8000-000000000002";
const C = (n: number) => `0263aaaa-2222-4000-8000-00000000000${n}`;
const SO_CON = C(1), SO_MON = C(2), COMPARTILHADO = C(3), ORFAO_DO_AG = C(4), ORFAO_ALHEIO = C(5);
const HASH_MON = "hash-cpf-so-montanes";

const contato = (quem: string, id: string) => countAs(quem, `select count(*) from public.contacts where id = '${id}'`);
const todos = (quem: string) => countAs(quem, `select count(*) from public.contacts where organization_id = '${ORG}' and display_name like 'AL-%'`);

function ligar(on: boolean): void {
  sql(on
    ? `update public.organizations set settings = jsonb_set(coalesce(settings,'{}'::jsonb), '{unit_access}', '{"enabled": true}'::jsonb) where id = '${ORG}'`
    : `update public.organizations set settings = coalesce(settings,'{}'::jsonb) - 'unit_access' where id = '${ORG}'`);
}

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${ADMIN}', 'cpa-0@invariant.test'), ('${GER}', 'cpa-1@invariant.test'),
      ('${AG}', 'cpa-2@invariant.test'), ('${AG_SEM}', 'cpa-3@invariant.test'), ('${ADMIN_OUTRA}', 'cpa-4@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'cpa-inv', 'Contato Alcance', 'Contato Alcance', '{"visibility_mode": "all"}'::jsonb),
      ('${OUTRA}', 'cpa-inv-b', 'Outra', 'Outra', '{}'::jsonb) on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${GER}', '${ORG}', 'manager', now()), ('${AG}', '${ORG}', 'agent', now()),
      ('${AG_SEM}', '${ORG}', 'agent', now()), ('${ADMIN_OUTRA}', '${OUTRA}', 'admin', now()) on conflict do nothing;
    insert into public.organization_units (id, organization_id, name) values ('${UNIT_CON}', '${ORG}', 'Conesul'), ('${UNIT_MON}', '${ORG}', 'Montanes') on conflict do nothing;
    insert into public.departments (id, organization_id, name, unit_id) values ('${D_CON}', '${ORG}', 'PI', '${UNIT_CON}'), ('${D_MON}', '${ORG}', 'Jur', '${UNIT_MON}') on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug, department_id) values
      ('${P_CON}', '${ORG}', 'F PI', 'cpa-pi', '${D_CON}'), ('${P_MON}', '${ORG}', 'F Jur', 'cpa-jur', '${D_MON}') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('0263aaaa-5555-4000-8000-000000000001', '${ORG}', '${P_CON}', 'Novo', 'novo', 1),
      ('0263aaaa-5555-4000-8000-000000000002', '${ORG}', '${P_MON}', 'Novo', 'novo', 1) on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name, created_by_user_id, cpf_hash, cpf_encrypted) values
      ('${SO_CON}', '${ORG}', 'AL-so-conesul', null, null, null),
      ('${SO_MON}', '${ORG}', 'AL-so-montanes', null, '${HASH_MON}', decode('00', 'hex')),
      ('${COMPARTILHADO}', '${ORG}', 'AL-compartilhado', null, null, null),
      ('${ORFAO_DO_AG}', '${ORG}', 'AL-orfao-do-agente', '${AG}', null, null),
      ('${ORFAO_ALHEIO}', '${ORG}', 'AL-orfao-alheio', '${AG_SEM}', null, null) on conflict do nothing;
    insert into public.crm_leads (organization_id, pipeline_id, stage_id, title, contact_id) values
      ('${ORG}', '${P_CON}', '0263aaaa-5555-4000-8000-000000000001', 'c1', '${SO_CON}'),
      ('${ORG}', '${P_CON}', '0263aaaa-5555-4000-8000-000000000001', 'c3a', '${COMPARTILHADO}'),
      ('${ORG}', '${P_MON}', '0263aaaa-5555-4000-8000-000000000002', 'c3b', '${COMPARTILHADO}'),
      ('${ORG}', '${P_MON}', '0263aaaa-5555-4000-8000-000000000002', 'c2', '${SO_MON}');
    insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values ('${ORG}', '${P_CON}', '${AG}') on conflict do nothing;
    insert into public.manager_units (organization_id, unit_id, user_id) values ('${ORG}', '${UNIT_CON}', '${GER}') on conflict do nothing;
  `);
});

describe("0263 · DESLIGADO = como hoje", () => {
  it("todo membro vê todo contato", () => {
    for (const quem of [ADMIN, GER, AG, AG_SEM]) expect(todos(quem), quem).toBe(5);
  });
});

describe("0263 · LIGADO", () => {
  beforeAll(() => ligar(true));

  it("o admin vê todos", () => expect(todos(ADMIN)).toBe(5));

  it("o gerente da Conesul vê os da Conesul, o compartilhado e os órfãos; NÃO o só da Montanes (CA-4)", () => {
    expect(contato(GER, SO_CON)).toBe(1);
    expect(contato(GER, COMPARTILHADO)).toBe(1);
    expect(contato(GER, ORFAO_ALHEIO)).toBe(1);
    expect(contato(GER, SO_MON)).toBe(0);
  });

  it("o atendente com acesso à Conesul vê o vínculo visível e o órfão que ELE criou; nunca o órfão alheio nem o da Montanes (Q-6)", () => {
    expect(contato(AG, SO_CON)).toBe(1);
    expect(contato(AG, COMPARTILHADO)).toBe(1); // tem card na Conesul, que ele vê
    expect(contato(AG, ORFAO_DO_AG)).toBe(1);
    expect(contato(AG, ORFAO_ALHEIO)).toBe(0);
    expect(contato(AG, SO_MON)).toBe(0);
  });

  it("o atendente sem acesso a funil nenhum só vê o órfão que criou", () => {
    expect(todos(AG_SEM)).toBe(1);
    expect(contato(AG_SEM, ORFAO_ALHEIO)).toBe(1);
  });

  it("não se atualiza nem se apaga o que não se vê", () => {
    expect(writeCountAs(AG, `update public.contacts set display_name = 'AL-invadido' where id = '${SO_MON}'`)).toBe(0);
    expect(writeCountAs(GER, `delete from public.contacts where id = '${SO_MON}'`)).toBe(0);
    expect(writeCountAs(AG, `update public.contacts set display_name = 'AL-orfao-do-agente' where id = '${ORFAO_DO_AG}'`)).toBe(1);
  });

  it("o atendente CADASTRA contato novo e o vê logo em seguida (não 'some')", () => {
    expect(writeCountAs(AG_SEM, `insert into public.contacts (id, organization_id, display_name, created_by_user_id) values ('0263aaaa-2222-4000-8000-0000000000aa', '${ORG}', 'AL-novo', '${AG_SEM}')`)).toBe(1);
    expect(contato(AG_SEM, "0263aaaa-2222-4000-8000-0000000000aa")).toBe(1);
  });
});

describe("0263 · 'já existe' devolve só exists", () => {
  it("quem está fora do alcance sabe que existe e nada mais; a função não devolve id nem nome", () => {
    expect(contato(AG, SO_MON)).toBe(0);
    expect(countAs(AG, `select case when public.fn_contact_exists_by_document('${ORG}', '${HASH_MON}') then 1 else 0 end`)).toBe(1);
    expect(sql(`select pg_typeof(public.fn_contact_exists_by_document('${ORG}', '${HASH_MON}'))::text`)).toBe("boolean");
  });

  it("hash inexistente → false; quem não é da organização → false (não vaza entre organizações)", () => {
    expect(countAs(AG, `select case when public.fn_contact_exists_by_document('${ORG}', 'nao-existe') then 1 else 0 end`)).toBe(0);
    expect(countAs(ADMIN_OUTRA, `select case when public.fn_contact_exists_by_document('${ORG}', '${HASH_MON}') then 1 else 0 end`)).toBe(0);
  });

  it("nenhuma função nova é executável por anon nem por PUBLIC", () => {
    for (const a of ["fn_can_view_contact(uuid,uuid)", "fn_contact_exists_by_document(uuid,text)"]) {
      expect(sql(`select has_function_privilege('anon', 'public.${a}', 'execute')::text || has_function_privilege('public', 'public.${a}', 'execute')::text`), a).toBe("falsefalse");
    }
  });
});

describe("0263 · volta a DESLIGADO", () => {
  beforeAll(() => ligar(false));
  it("tudo como antes", () => {
    for (const quem of [GER, AG, AG_SEM]) expect(todos(quem)).toBeGreaterThanOrEqual(5);
  });
});
