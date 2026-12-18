import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql, writeCountAs } from "./gov-helpers";

/**
 * P1d-3 DO PILOTO (migration 0280), D-3: o contato do PARTICIPANTE de um negócio abre para quem vê o negócio.
 *
 * Antes: o card listava o participante e o clique dava "não encontrado" (o contato dele não tinha outro vínculo visível).
 * Regra: quem vê o negócio vê o participante; participante de negócio que a pessoa NÃO vê continua fora do alcance e conta como
 * vínculo (não vira "órfão", que o gerente veria). As duas cópias da regra (`public.fn_can_view_contact` e
 * `private_acesso.fn_can_view_contact_ctx`, esta usada pela tarefa) têm de concordar. Namespace `0281aaaa`.
 */
const ORG = "0281aaaa-0000-4000-8000-000000000001";
const U = (n: number) => `0281aaaa-1111-4000-8000-00000000000${n}`;
const ADMIN = U(1), GER_A = U(2), GER_B = U(3), AG_A = U(4), AG_B = U(5);
const UNIT_A = "0281aaaa-6666-4000-8000-000000000001";
const UNIT_B = "0281aaaa-6666-4000-8000-000000000002";
const D_A = "0281aaaa-4444-4000-8000-000000000001";
const D_B = "0281aaaa-4444-4000-8000-000000000002";
const P_A = "0281aaaa-7777-4000-8000-000000000001";
const P_B = "0281aaaa-7777-4000-8000-000000000002";
const S_A = "0281aaaa-5555-4000-8000-000000000001";
const S_B = "0281aaaa-5555-4000-8000-000000000002";
const C_TITULAR_A = "0281aaaa-2222-4000-8000-000000000001";
const C_TITULAR_B = "0281aaaa-2222-4000-8000-000000000002";
const C_PARTICIPANTE_A = "0281aaaa-2222-4000-8000-000000000003"; // só participa do negócio de A
const C_ORFAO = "0281aaaa-2222-4000-8000-000000000004"; // sem nenhum vínculo
const L_A = "0281aaaa-8888-4000-8000-000000000001";
const L_B = "0281aaaa-8888-4000-8000-000000000002";
const AGENDA_SEM_CONVERSA = "0281aaaa-aaaa-4000-8000-000000000001";
const T_PARTICIPANTE = "0281aaaa-9999-4000-8000-000000000001";

const contato = (quem: string, id: string) => countAs(quem, `select count(*) from public.contacts where id = '${id}'`);
const fnPublica = (quem: string, id: string) =>
  countAs(quem, `select case when public.fn_can_view_contact('${ORG}', '${id}') then 1 else 0 end`);
const tarefa = (quem: string) => countAs(quem, `select count(*) from public.crm_tasks where id = '${T_PARTICIPANTE}'`);

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${ADMIN}', 'd3-0@invariant.test'), ('${GER_A}', 'd3-1@invariant.test'),
      ('${GER_B}', 'd3-2@invariant.test'), ('${AG_A}', 'd3-3@invariant.test'), ('${AG_B}', 'd3-4@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'd3-inv', 'D3', 'D3', '{"visibility_mode": "all", "unit_access": {"enabled": true}}'::jsonb) on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${GER_A}', '${ORG}', 'manager', now()), ('${GER_B}', '${ORG}', 'manager', now()),
      ('${AG_A}', '${ORG}', 'agent', now()), ('${AG_B}', '${ORG}', 'agent', now()) on conflict do nothing;
    insert into public.organization_units (id, organization_id, name) values ('${UNIT_A}', '${ORG}', 'A'), ('${UNIT_B}', '${ORG}', 'B') on conflict do nothing;
    insert into public.departments (id, organization_id, name, unit_id) values ('${D_A}', '${ORG}', 'DA', '${UNIT_A}'), ('${D_B}', '${ORG}', 'DB', '${UNIT_B}') on conflict do nothing;
    insert into public.department_members (organization_id, department_id, user_id) values
      ('${ORG}', '${D_A}', '${AG_A}'), ('${ORG}', '${D_B}', '${AG_B}') on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug, department_id) values
      ('${P_A}', '${ORG}', 'F A', 'd3-a', '${D_A}'), ('${P_B}', '${ORG}', 'F B', 'd3-b', '${D_B}') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${S_A}', '${ORG}', '${P_A}', 'Novo', 'novo', 1), ('${S_B}', '${ORG}', '${P_B}', 'Novo', 'novo', 1) on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name) values
      ('${C_TITULAR_A}', '${ORG}', 'D3-titular-a'), ('${C_TITULAR_B}', '${ORG}', 'D3-titular-b'),
      ('${C_PARTICIPANTE_A}', '${ORG}', 'D3-participante-a'), ('${C_ORFAO}', '${ORG}', 'D3-orfao') on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, contact_id) values
      ('${L_A}', '${ORG}', '${P_A}', '${S_A}', 'la', '${C_TITULAR_A}'), ('${L_B}', '${ORG}', '${P_B}', '${S_B}', 'lb', '${C_TITULAR_B}') on conflict do nothing;
    insert into public.crm_lead_participants (organization_id, lead_id, contact_id, role) values
      ('${ORG}', '${L_A}', '${C_PARTICIPANTE_A}', 'cônjuge') on conflict do nothing;
    insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values
      ('${ORG}', '${P_A}', '${AG_A}'), ('${ORG}', '${P_B}', '${AG_B}') on conflict do nothing;
    insert into public.manager_units (organization_id, unit_id, user_id) values
      ('${ORG}', '${UNIT_A}', '${GER_A}'), ('${ORG}', '${UNIT_B}', '${GER_B}') on conflict do nothing;
    insert into public.calendar_appointments (id, organization_id, title, starts_at, ends_at, contact_id, owner_user_id)
      values ('${AGENDA_SEM_CONVERSA}', '${ORG}', 'Agenda sem conversa', now(), now() + interval '1 hour', '${C_TITULAR_A}', '${AG_A}')
      on conflict do nothing;
    insert into public.crm_tasks (id, organization_id, title, lead_id, contact_id, assigned_to, created_by) values
      ('${T_PARTICIPANTE}', '${ORG}', 't-participante', null, '${C_PARTICIPANTE_A}', null, '${ADMIN}') on conflict do nothing;
  `);
});

describe("D-3 · contato do participante (interruptor LIGADO)", () => {
  it("quem vê o negócio abre o contato do participante: atendente e gerente da unidade A, e o admin", () => {
    for (const quem of [AG_A, GER_A, ADMIN]) {
      expect(contato(quem, C_PARTICIPANTE_A), `contacts de ${quem}`).toBe(1);
      expect(fnPublica(quem, C_PARTICIPANTE_A), `fn_can_view_contact de ${quem}`).toBe(1);
    }
  });

  it("quem NÃO vê o negócio não abre o participante: atendente e gerente da unidade B; ele não vira 'órfão' do gerente", () => {
    for (const quem of [AG_B, GER_B]) {
      expect(contato(quem, C_PARTICIPANTE_A), `contacts de ${quem}`).toBe(0);
      expect(fnPublica(quem, C_PARTICIPANTE_A), `fn_can_view_contact de ${quem}`).toBe(0);
    }
  });

  it("a cópia da regra usada pela tarefa concorda: a tarefa do contato-participante segue o mesmo alcance", () => {
    expect(tarefa(AG_A)).toBe(1);
    expect(tarefa(GER_A)).toBe(1);
    expect(tarefa(AG_B)).toBe(0);
    expect(tarefa(GER_B)).toBe(0);
  });

  it("sem regressão: o titular do negócio de B segue fora de A, e o contato ÓRFÃO segue visível ao gerente e invisível ao atendente", () => {
    expect(contato(AG_A, C_TITULAR_B)).toBe(0);
    expect(contato(GER_B, C_ORFAO)).toBe(1);
    expect(contato(GER_A, C_ORFAO)).toBe(1);
    expect(contato(AG_A, C_ORFAO)).toBe(0);
  });
});

describe("Agenda sem conversa · duas unidades", () => {
  it("responsável e gerente da sua unidade leem o agendamento, na listagem e por ID", () => {
    const agenda = (quem: string, filtro: string) =>
      countAs(quem, `select count(*) from public.calendar_appointments where organization_id = '${ORG}' ${filtro}`);

    for (const filtro of ["", `and id = '${AGENDA_SEM_CONVERSA}'`]) {
      for (const quem of [ADMIN, GER_A, AG_A]) expect(agenda(quem, filtro), quem).toBe(1);
      for (const quem of [GER_B, AG_B]) {
        expect(agenda(quem, filtro), quem).toBe(0);
      }
    }
  });
  it("permite criar e editar na própria unidade, e recusa escrita de outra unidade", () => {
    const inserir = (id: string, owner: string) =>
      `insert into public.calendar_appointments (id, organization_id, title, starts_at, ends_at, owner_user_id)
        values ('${id}', '${ORG}', 'Manual', now() + interval '1 day', now() + interval '25 hours', '${owner}')`;
    const proprio = "0281aaaa-aaaa-4000-8000-000000000002";
    const alheio = "0281aaaa-aaaa-4000-8000-000000000003";
    const editar = `update public.calendar_appointments set title = 'Atualizado' where id = '${AGENDA_SEM_CONVERSA}'`;
    try {
      expect(writeCountAs(AG_A, inserir(proprio, AG_A))).toBe(1);
      expect(writeCountAs(AG_B, inserir(alheio, AG_A))).toBe(0);
      expect(writeCountAs(GER_A, editar)).toBe(1);
      expect(writeCountAs(GER_B, editar)).toBe(0);
    } finally {
      sql(`delete from public.calendar_appointments where id in ('${proprio}', '${alheio}')`);
    }
  });

});
