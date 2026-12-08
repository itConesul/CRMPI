import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql, writeCountAs } from "./gov-helpers";

/**
 * MENSAGENS AGENDADAS (PRD-05, #71; `docs/specs/sdd/71-agendamento-de-mensagens/`, migration 0267).
 *
 *  - CA-22: só lê quem é `agent`+ e vê a conversa (organização, setor, unidade), e o navegador não escreve na
 *    tabela. Quem grava é o servidor.
 *  - CA-31: anonimizar o contato cancela as pendentes e não deixa texto nenhum.
 *
 * Também medem o que o disparador (T2) vai supor: o banco recusa agendada de uma organização apontando para a
 * conversa de outra, e estado fora do vocabulário.
 */

const id = (bloco: string, n: number) => `0267aaaa-${bloco}-4000-8000-00000000000${n}`;
const ORG = id("0000", 1);
const ORG_B = id("0000", 2);
const ADMIN = id("1111", 1);
const AG_A = id("1111", 2); // agent do departamento A (unidade 1)
const AG_B = id("1111", 3); // agent do departamento B (unidade 2)
const VIEWER = id("1111", 4);
const GER_UNIDADE_1 = id("1111", 5);
const DE_FORA = id("1111", 6); // admin só da ORG_B
const UNIDADE_1 = id("6666", 1);
const UNIDADE_2 = id("6666", 2);
const DEP_A = id("4444", 1);
const DEP_B = id("4444", 2);
const CANAL = id("3333", 1);
const CANAL_B = id("3333", 2);
const CONTATO_A = id("2222", 1);
const CONTATO_B = id("2222", 2);
const CONTATO_FORA = id("2222", 3);
const CONV_A = id("9999", 1);
const CONV_B = id("9999", 2);
const CONV_FORA = id("9999", 3);
const AG1 = id("5555", 1); // pendente em CONV_A
const AG2 = id("5555", 2); // enviada em CONV_A
const AG3 = id("5555", 3); // pendente em CONV_B

const le = (quem: string, agendada: string) =>
  countAs(quem, `select count(*) from public.scheduled_messages where id = '${agendada}'`);

const interruptor = (chave: "department_isolation" | "unit_access", ligado: boolean) =>
  sql(
    ligado
      ? `update public.organizations set settings = jsonb_set(coalesce(settings,'{}'::jsonb), '{${chave}}', '{"enabled": true}'::jsonb) where id = '${ORG}'`
      : `update public.organizations set settings = coalesce(settings,'{}'::jsonb) - '${chave}' where id = '${ORG}'`,
  );

/** O comando como `authenticated`: devolve "recusado" quando o banco nega o privilégio. */
function escrever(quem: string, comando: string): string {
  try {
    return String(writeCountAs(quem, comando));
  } catch (err) {
    const stderr = String((err as { stderr?: Buffer | string }).stderr ?? "");
    if (stderr.includes("permission denied")) return "recusado";
    throw err;
  }
}

function erroDe(comando: string): string {
  try {
    sql(comando);
    return "";
  } catch (err) {
    return String((err as { stderr?: Buffer | string }).stderr ?? "");
  }
}

const inserir = (agendada: string, org: string, conversa: string, status = "pending", body = "'Texto agendado'") =>
  `insert into public.scheduled_messages (id, organization_id, conversation_id, body, scheduled_for, status)
   values ('${agendada}', '${org}', '${conversa}', ${body}, now() + interval '1 day', '${status}')`;

beforeAll(() => {
  const usuarios = [
    [ADMIN, "admin", ORG],
    [AG_A, "agent", ORG],
    [AG_B, "agent", ORG],
    [VIEWER, "viewer", ORG],
    [GER_UNIDADE_1, "manager", ORG],
    [DE_FORA, "admin", ORG_B],
  ] as const;
  sql(`
    insert into auth.users (id, email) values ${usuarios.map(([u], i) => `('${u}', 'agd-${i}@invariant.test')`).join(", ")} on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'agd-inv', 'Agendadas', 'Agendadas', '{"visibility_mode": "all"}'::jsonb),
      ('${ORG_B}', 'agd-inv-b', 'Outra', 'Outra', '{"visibility_mode": "all"}'::jsonb) on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ${usuarios.map(([u, role, org]) => `('${u}', '${org}', '${role}', now())`).join(", ")} on conflict do nothing;
    insert into public.organization_units (id, organization_id, name) values
      ('${UNIDADE_1}', '${ORG}', 'Unidade 1'), ('${UNIDADE_2}', '${ORG}', 'Unidade 2') on conflict do nothing;
    insert into public.departments (id, organization_id, name, unit_id) values
      ('${DEP_A}', '${ORG}', 'A', '${UNIDADE_1}'), ('${DEP_B}', '${ORG}', 'B', '${UNIDADE_2}') on conflict do nothing;
    insert into public.department_members (organization_id, department_id, user_id) values
      ('${ORG}', '${DEP_A}', '${AG_A}'), ('${ORG}', '${DEP_B}', '${AG_B}') on conflict do nothing;
    insert into public.manager_units (organization_id, unit_id, user_id) values
      ('${ORG}', '${UNIDADE_1}', '${GER_UNIDADE_1}') on conflict do nothing;
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values
      ('${CANAL}', '${ORG}', 'agd-canal', decode('00', 'hex')), ('${CANAL_B}', '${ORG_B}', 'agd-canal-b', decode('00', 'hex')) on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name) values
      ('${CONTATO_A}', '${ORG}', 'Cliente A'), ('${CONTATO_B}', '${ORG}', 'Cliente B'), ('${CONTATO_FORA}', '${ORG_B}', 'Cliente de fora') on conflict do nothing;
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, department_id) values
      ('${CONV_A}', '${ORG}', '${CONTATO_A}', '${CANAL}', 'open', '${DEP_A}'),
      ('${CONV_B}', '${ORG}', '${CONTATO_B}', '${CANAL}', 'open', '${DEP_B}'),
      ('${CONV_FORA}', '${ORG_B}', '${CONTATO_FORA}', '${CANAL_B}', 'open', null) on conflict do nothing;
    ${inserir(AG1, ORG, CONV_A)} on conflict do nothing;
    ${inserir(AG2, ORG, CONV_A, "sent")} on conflict do nothing;
    ${inserir(AG3, ORG, CONV_B)} on conflict do nothing;
  `);
});

describe("CA-22 · quem lê uma agendada", () => {
  it("CA-22: quem é agent ou acima e vê a conversa lê; viewer e outra organização não", () => {
    expect(le(ADMIN, AG1)).toBe(1);
    expect(le(AG_A, AG1)).toBe(1);
    expect(le(AG_B, AG1)).toBe(1);
    expect(le(VIEWER, AG1)).toBe(0);
    expect(le(DE_FORA, AG1)).toBe(0);
  });

  it("CA-22: com o isolamento por setor ligado, o agente de outro departamento não lê", () => {
    interruptor("department_isolation", true);
    try {
      expect(le(AG_A, AG1)).toBe(1);
      expect(le(AG_B, AG1)).toBe(0);
      expect(le(AG_B, AG3)).toBe(1);
    } finally {
      interruptor("department_isolation", false);
    }
  });

  it("CA-22: com o acesso por unidade ligado, o gerente não lê a agendada de outra unidade", () => {
    interruptor("unit_access", true);
    try {
      expect(le(GER_UNIDADE_1, AG1)).toBe(1);
      expect(le(GER_UNIDADE_1, AG3)).toBe(0);
      expect(le(ADMIN, AG3)).toBe(1);
    } finally {
      interruptor("unit_access", false);
    }
  });

  it("CA-22: o navegador não insere, não altera e não apaga, nem o admin", () => {
    expect(escrever(ADMIN, inserir(id("5555", 4), ORG, CONV_A))).toBe("recusado");
    expect(escrever(ADMIN, `update public.scheduled_messages set body = 'x' where id = '${AG1}'`)).toBe("recusado");
    expect(escrever(ADMIN, `delete from public.scheduled_messages where id = '${AG1}'`)).toBe("recusado");
  });

  it("CA-22: o papel anônimo não tem privilégio nenhum na tabela, e a RLS está ligada", () => {
    const privilegios = sql(
      `select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name = 'scheduled_messages' and grantee = 'anon'`,
    );
    expect(privilegios).toBe("0");
    expect(sql(`select relrowsecurity from pg_class where oid = 'public.scheduled_messages'::regclass`)).toBe("t");
  });

  it("CA-22: a conversa tem de ser da mesma organização, e o estado do vocabulário", () => {
    expect(erroDe(inserir(id("5555", 5), ORG, CONV_FORA))).toMatch(/foreign key/);
    expect(erroDe(inserir(id("5555", 6), ORG, CONV_A, "talvez"))).toMatch(/check constraint/);
    expect(erroDe(inserir(id("5555", 7), ORG, CONV_A, "pending", "null"))).toMatch(/check constraint/);
    expect(erroDe(inserir(id("5555", 8), ORG, CONV_A, "pending", "repeat('a', 4097)"))).toMatch(/check constraint/);
  });
});

describe("CA-31 · anonimização", () => {
  beforeAll(() => {
    sql(`update public.contacts set is_anonymized = true, anonymized_at = now() where id = '${CONTATO_A}'`);
  });

  const linha = (agendada: string) =>
    sql(`select status || '|' || coalesce(body, '(sem texto)') || '|' || coalesce(outcome_reason, '-') from public.scheduled_messages where id = '${agendada}'`);

  it("CA-31: a pendente fica cancelada e sem texto", () => {
    expect(linha(AG1)).toBe("cancelled|(sem texto)|contact_anonymized");
  });

  it("CA-31: a já enviada mantém o desfecho e perde o texto", () => {
    expect(linha(AG2)).toBe("sent|(sem texto)|-");
  });

  it("CA-31: a agendada de outro contato não é tocada", () => {
    expect(linha(AG3)).toBe("pending|Texto agendado|-");
  });
});
