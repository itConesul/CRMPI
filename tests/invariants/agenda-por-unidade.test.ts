import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql, writeCountAs } from "./gov-helpers";

/**
 * A AGENDA ENTRE UNIDADES (pendência de ativação `tabelas_filhas_de_contato`, migrations 0280 e 0284).
 *
 * Complementa `p1d3-contato-do-participante.test.ts` (leitura e escrita do agendamento sem conversa) com o que faltava provar
 * antes de liberar o interruptor: exclusão entre unidades, agendamento sem responsável e a agenda do Google (conexão e eventos,
 * que guardam o TÍTULO do compromisso). Com o interruptor DESLIGADO, prova que nada muda para quem já usa. Namespace `0284aaaa`.
 */
const ORG = "0284aaaa-0000-4000-8000-000000000001";
const ORG_OFF = "0284aaaa-0000-4000-8000-000000000002";
const U = (n: number) => `0284aaaa-1111-4000-8000-00000000000${n}`;
const ADMIN = U(1), GER_A = U(2), GER_B = U(3), AG_A = U(4), AG_B = U(5), AG_OFF = U(6), AG_OFF2 = U(7);
const UNIT_A = "0284aaaa-6666-4000-8000-000000000001";
const UNIT_B = "0284aaaa-6666-4000-8000-000000000002";
const D_A = "0284aaaa-4444-4000-8000-000000000001";
const D_B = "0284aaaa-4444-4000-8000-000000000002";
const SEM_DONO = "0284aaaa-aaaa-4000-8000-000000000001";
const DE_A = "0284aaaa-aaaa-4000-8000-000000000002";
const CON_A = "0284aaaa-cccc-4000-8000-000000000001";
const CON_OFF = "0284aaaa-cccc-4000-8000-000000000002";
const EV_A = "0284aaaa-eeee-4000-8000-000000000001";
const EV_OFF = "0284aaaa-eeee-4000-8000-000000000002";

const conta = (quem: string, tabela: string, id: string) =>
  countAs(quem, `select count(*) from public.${tabela} where id = '${id}'`);

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${ADMIN}', 'ag284-1@invariant.test'), ('${GER_A}', 'ag284-2@invariant.test'),
      ('${GER_B}', 'ag284-3@invariant.test'), ('${AG_A}', 'ag284-4@invariant.test'), ('${AG_B}', 'ag284-5@invariant.test'),
      ('${AG_OFF}', 'ag284-6@invariant.test'), ('${AG_OFF2}', 'ag284-7@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'ag284-on', 'AG284', 'AG284', '{"visibility_mode": "all", "unit_access": {"enabled": true}}'::jsonb),
      ('${ORG_OFF}', 'ag284-off', 'AG284 off', 'AG284 off', '{"visibility_mode": "all"}'::jsonb) on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${GER_A}', '${ORG}', 'manager', now()), ('${GER_B}', '${ORG}', 'manager', now()),
      ('${AG_A}', '${ORG}', 'agent', now()), ('${AG_B}', '${ORG}', 'agent', now()),
      ('${AG_OFF}', '${ORG_OFF}', 'agent', now()), ('${AG_OFF2}', '${ORG_OFF}', 'agent', now()) on conflict do nothing;
    insert into public.organization_units (id, organization_id, name) values ('${UNIT_A}', '${ORG}', 'A'), ('${UNIT_B}', '${ORG}', 'B') on conflict do nothing;
    insert into public.departments (id, organization_id, name, unit_id) values ('${D_A}', '${ORG}', 'DA', '${UNIT_A}'), ('${D_B}', '${ORG}', 'DB', '${UNIT_B}') on conflict do nothing;
    insert into public.department_members (organization_id, department_id, user_id) values
      ('${ORG}', '${D_A}', '${AG_A}'), ('${ORG}', '${D_B}', '${AG_B}') on conflict do nothing;
    insert into public.manager_units (organization_id, unit_id, user_id) values
      ('${ORG}', '${UNIT_A}', '${GER_A}'), ('${ORG}', '${UNIT_B}', '${GER_B}') on conflict do nothing;
    insert into public.calendar_appointments (id, organization_id, title, starts_at, ends_at, owner_user_id) values
      ('${SEM_DONO}', '${ORG}', 'Sem responsável', now(), now() + interval '1 hour', null),
      ('${DE_A}', '${ORG}', 'Do atendente A', now() + interval '2 hours', now() + interval '3 hours', '${AG_A}') on conflict do nothing;
    insert into public.calendar_connections (id, organization_id, user_id, account_email, status) values
      ('${CON_A}', '${ORG}', '${AG_A}', 'a@invariant.test', 'healthy'),
      ('${CON_OFF}', '${ORG_OFF}', '${AG_OFF}', 'off@invariant.test', 'healthy') on conflict do nothing;
    insert into public.calendar_external_events (id, organization_id, connection_id, external_calendar_id, external_event_id, title, starts_at, ends_at) values
      ('${EV_A}', '${ORG}', '${CON_A}', 'primary', 'ev-a', 'Consulta particular de A', now(), now() + interval '1 hour'),
      ('${EV_OFF}', '${ORG_OFF}', '${CON_OFF}', 'primary', 'ev-off', 'Consulta particular', now(), now() + interval '1 hour') on conflict do nothing;
  `);
});

describe("Agenda entre unidades · interruptor LIGADO", () => {
  it("agendamento sem responsável não tem unidade: só o admin o vê", () => {
    expect(conta(ADMIN, "calendar_appointments", SEM_DONO)).toBe(1);
    for (const quem of [GER_A, GER_B, AG_A, AG_B]) expect(conta(quem, "calendar_appointments", SEM_DONO), quem).toBe(0);
  });

  it("a outra unidade não apaga o agendamento; o gerente da unidade apaga", () => {
    const apagar = `delete from public.calendar_appointments where id = '${DE_A}'`;
    expect(writeCountAs(GER_B, apagar)).toBe(0);
    expect(writeCountAs(AG_B, apagar)).toBe(0);
    expect(conta(ADMIN, "calendar_appointments", DE_A)).toBe(1);
  });

  it("a conexão do Google segue o dono: ele, o gerente da unidade dele e o admin; a outra unidade não", () => {
    for (const quem of [AG_A, GER_A, ADMIN]) expect(conta(quem, "calendar_connections", CON_A), quem).toBe(1);
    for (const quem of [GER_B, AG_B]) expect(conta(quem, "calendar_connections", CON_A), quem).toBe(0);
  });

  it("o evento do Google (que guarda o título) segue a conexão, também lido pela view", () => {
    for (const tabela of ["calendar_external_events", "calendar_selected_external_events"]) {
      for (const quem of [AG_A, GER_A, ADMIN]) expect(conta(quem, tabela, EV_A), `${tabela} ${quem}`).toBe(1);
      for (const quem of [GER_B, AG_B]) expect(conta(quem, tabela, EV_A), `${tabela} ${quem}`).toBe(0);
    }
  });
});

describe("Agenda · interruptor DESLIGADO", () => {
  it("o dono lê a própria conexão e os próprios eventos", () => {
    expect(conta(AG_OFF, "calendar_connections", CON_OFF)).toBe(1);
    expect(conta(AG_OFF, "calendar_external_events", EV_OFF)).toBe(1);
  });

  it("outro atendente não lê o título dos eventos do Google de um colega (a conexão já não era dele)", () => {
    expect(conta(AG_OFF2, "calendar_connections", CON_OFF)).toBe(0);
    expect(conta(AG_OFF2, "calendar_external_events", EV_OFF)).toBe(0);
  });
});
