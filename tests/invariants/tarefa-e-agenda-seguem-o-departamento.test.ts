import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql, writeCountAs } from "./gov-helpers";

/**
 * Migration 0287 — decisão do dono (2026-12-26): contato é de todos os departamentos; tarefa e agenda seguem o departamento.
 * Isolamento ligado, acesso por unidade desligado (o piloto). Isolamento desligado: nada muda. Namespace `0287aaaa`.
 */
const ORG = "0287aaaa-0000-4000-8000-000000000001";
const U = (n: number) => `0287aaaa-1111-4000-8000-00000000000${n}`;
const ADMIN = U(1), GER = U(2), COM = U(3), COM2 = U(4), FIN = U(5), VIEW_COM = U(6);
const D_COM = "0287aaaa-4444-4000-8000-000000000001";
const D_FIN = "0287aaaa-4444-4000-8000-000000000002";
const P_COM = "0287aaaa-5555-4000-8000-000000000001";
const P_FIN = "0287aaaa-5555-4000-8000-000000000002";
const S_COM = "0287aaaa-6666-4000-8000-000000000001";
const S_FIN = "0287aaaa-6666-4000-8000-000000000002";
const L_COM = "0287aaaa-7777-4000-8000-000000000001";
const L_FIN = "0287aaaa-7777-4000-8000-000000000002";
const CONTATO = "0287aaaa-2222-4000-8000-000000000001";
const SESSAO = "0287aaaa-3333-4000-8000-000000000001";
const CONV_COM = "0287aaaa-3333-4000-8000-000000000002";
const T = (n: number) => `0287aaaa-9999-4000-8000-00000000000${n}`;
const T_COM = T(1), T_FIN = T(2), T_CONTATO_FIN = T(3), T_SOLTA_FIN = T(4), T_FIN_PARA_COM = T(5);
const A = (n: number) => `0287aaaa-aaaa-4000-8000-00000000000${n}`;
const A_FIN = A(1), A_COM = A(2), A_CONVERSA = A(3), A_CONVERSA_FIN = A(4);

const ve = (quem: string, tabela: string, id: string) => countAs(quem, `select count(*) from public.${tabela} where id = '${id}'`);
const tarefa = (quem: string, id: string) => ve(quem, "crm_tasks", id);
const agenda = (quem: string, id: string) => ve(quem, "calendar_appointments", id);
const isolar = (on: boolean) =>
  sql(`update public.organizations set settings = '{"visibility_mode": "all", "department_isolation": {"enabled": ${on}}}'::jsonb where id = '${ORG}'`);

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${ADMIN}', 't287-1@invariant.test'), ('${GER}', 't287-2@invariant.test'),
      ('${COM}', 't287-3@invariant.test'), ('${COM2}', 't287-4@invariant.test'), ('${FIN}', 't287-5@invariant.test'),
      ('${VIEW_COM}', 't287-6@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values ('${ORG}', 't287', 'T287', 'T287') on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${GER}', '${ORG}', 'manager', now()), ('${COM}', '${ORG}', 'agent', now()),
      ('${COM2}', '${ORG}', 'agent', now()), ('${FIN}', '${ORG}', 'agent', now()), ('${VIEW_COM}', '${ORG}', 'viewer', now()) on conflict do nothing;
    insert into public.departments (id, organization_id, name) values ('${D_COM}', '${ORG}', 'Comercial'), ('${D_FIN}', '${ORG}', 'Financeiro') on conflict do nothing;
    insert into public.department_members (organization_id, department_id, user_id) values ('${ORG}', '${D_COM}', '${COM}'),
      ('${ORG}', '${D_COM}', '${COM2}'), ('${ORG}', '${D_COM}', '${VIEW_COM}'), ('${ORG}', '${D_FIN}', '${FIN}') on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug, department_id) values
      ('${P_COM}', '${ORG}', 'Com', 't287-com', '${D_COM}'), ('${P_FIN}', '${ORG}', 'Fin', 't287-fin', '${D_FIN}') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${S_COM}', '${ORG}', '${P_COM}', 'E', 'etapa', 1000), ('${S_FIN}', '${ORG}', '${P_FIN}', 'E', 'etapa', 1000) on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name) values ('${CONTATO}', '${ORG}', 'João') on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, tags) values
      ('${L_COM}', '${ORG}', '${P_COM}', '${S_COM}', 'Com', '{}'), ('${L_FIN}', '${ORG}', '${P_FIN}', '${S_FIN}', 'Fin', '{}') on conflict do nothing;
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values
      ('${SESSAO}', '${ORG}', 't287', 'x') on conflict do nothing;
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, department_id) values
      ('${CONV_COM}', '${ORG}', '${CONTATO}', '${SESSAO}', 'open', '${D_COM}') on conflict do nothing;
    insert into public.crm_tasks (id, organization_id, title, lead_id, contact_id, assigned_to, created_by) values
      ('${T_COM}', '${ORG}', 'com', '${L_COM}', null, null, '${GER}'),
      ('${T_FIN}', '${ORG}', 'cobrar', '${L_FIN}', '${CONTATO}', null, '${GER}'),
      ('${T_CONTATO_FIN}', '${ORG}', 'contato', null, '${CONTATO}', null, '${FIN}'),
      ('${T_SOLTA_FIN}', '${ORG}', 'solta', null, null, '${FIN}', '${GER}'),
      ('${T_FIN_PARA_COM}', '${ORG}', 'passada', '${L_FIN}', null, '${COM}', '${FIN}') on conflict do nothing;
    insert into public.calendar_appointments (id, organization_id, title, starts_at, ends_at, owner_user_id, conversation_id, contact_id) values
      ('${A_FIN}', '${ORG}', 'fin', now(), now() + interval '1 hour', '${FIN}', null, null),
      ('${A_COM}', '${ORG}', 'com', now(), now() + interval '1 hour', '${COM}', null, null),
      ('${A_CONVERSA}', '${ORG}', 'da conversa', now() + interval '2 hours', now() + interval '3 hours', '${COM}', '${CONV_COM}', '${CONTATO}'),
      ('${A_CONVERSA_FIN}', '${ORG}', 'da conversa, do fin', now() + interval '4 hours', now() + interval '5 hours', '${FIN}', '${CONV_COM}', '${CONTATO}') on conflict do nothing;
  `);
  isolar(true);
});

describe("0287 · tarefas com o isolamento ligado", () => {
  it("a tarefa de negócio segue o departamento do negócio, mesmo com contato (que é de todos)", () => {
    for (const quem of [COM, COM2, VIEW_COM]) {
      expect(tarefa(quem, T_COM), quem).toBe(1);
      expect(tarefa(quem, T_FIN), quem).toBe(0);
      expect(ve(quem, "contacts", CONTATO), quem).toBe(1);
    }
    expect(tarefa(FIN, T_FIN)).toBe(1);
    expect(tarefa(FIN, T_COM)).toBe(0);
  });

  it("a tarefa sem negócio é de quem divide departamento com quem a criou ou recebeu", () => {
    for (const t of [T_CONTATO_FIN, T_SOLTA_FIN]) {
      expect(tarefa(FIN, t), t).toBe(1);
      expect(tarefa(COM, t), t).toBe(0);
    }
  });

  it("gerente e admin veem todas", () => {
    for (const quem of [GER, ADMIN]) for (const t of [T_COM, T_FIN, T_CONTATO_FIN, T_SOLTA_FIN, T_FIN_PARA_COM]) expect(tarefa(quem, t)).toBe(1);
  });

  it("quem recebeu tarefa de outro departamento a vê e a conclui; o colega dele não a vê nem altera", () => {
    const concluir = `update public.crm_tasks set status = 'done' where id = '${T_FIN_PARA_COM}'`;
    expect(tarefa(COM, T_FIN_PARA_COM)).toBe(1);
    expect(writeCountAs(COM, concluir)).toBe(1);
    expect(tarefa(COM2, T_FIN_PARA_COM)).toBe(0);
    expect(writeCountAs(COM2, concluir)).toBe(0);
  });

  it("outro departamento não altera, não apaga e não pendura tarefa no negócio alheio", () => {
    expect(writeCountAs(COM, `update public.crm_tasks set title = 'x' where id = '${T_FIN}'`)).toBe(0);
    expect(writeCountAs(COM, `delete from public.crm_tasks where id = '${T_FIN}'`)).toBe(0);
    const criar = (lead: string) => `insert into public.crm_tasks (organization_id, title, lead_id, created_by) values ('${ORG}', 'n', '${lead}', '${COM}')`;
    let recusou = false;
    try { recusou = writeCountAs(COM, criar(L_FIN)) === 0; } catch { recusou = true; }
    expect(recusou).toBe(true);
    expect(writeCountAs(COM, criar(L_COM))).toBe(1);
  });
});

describe("0287 · agenda com o isolamento ligado", () => {
  it("o compromisso segue o departamento do responsável; gerente e admin veem todos", () => {
    for (const quem of [COM, COM2, VIEW_COM]) {
      expect(agenda(quem, A_COM), quem).toBe(1);
      expect(agenda(quem, A_FIN), quem).toBe(0);
    }
    expect(agenda(FIN, A_FIN)).toBe(1);
    expect(agenda(FIN, A_COM)).toBe(0);
    for (const quem of [GER, ADMIN]) for (const a of [A_COM, A_FIN, A_CONVERSA]) expect(agenda(quem, a)).toBe(1);
  });

  it("quem marca para outro departamento consegue marcar e continua vendo", () => {
    expect(
      writeCountAs(COM, `insert into public.calendar_appointments (organization_id, title, starts_at, ends_at, owner_user_id, created_by_user_id)
        values ('${ORG}', 'reunião', now() + interval '9 hours', now() + interval '10 hours', '${FIN}', '${COM}')`),
    ).toBe(1);
  });

  it("o compromisso de uma conversa segue a conversa, mesmo para o responsável de outro departamento", () => {
    expect(agenda(COM2, A_CONVERSA)).toBe(1);
    expect(agenda(FIN, A_CONVERSA)).toBe(0);
    expect(agenda(FIN, A_CONVERSA_FIN)).toBe(0); // o horário conta como ocupado (fn_agenda_ocupacao);
  });
});

describe("0287 · isolamento DESLIGADO", () => {
  it("nada muda: todos veem as tarefas e os compromissos da organização", () => {
    isolar(false);
    try {
      expect(tarefa(COM, T_FIN)).toBe(1);
      expect(tarefa(COM, T_SOLTA_FIN)).toBe(1);
      expect(agenda(COM, A_FIN)).toBe(1);
    } finally {
      isolar(true);
    }
  });
});
