import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * T4b da #67, PR 1 (CA-3 e CA-6): ninguém ficou na assinatura antiga de `fn_can_view_conversation`, e quem escreve
 * pela porta do banco só alcança o que enxerga. `docs/specs/sdd/67-t4b-regra-de-setor-no-banco/`.
 */
const ORG = "4b400000-0000-4000-8000-000000000001";
const CANAL = "4b400000-2222-4000-8000-000000000001";
const SETOR_A = "4b400000-5555-4000-8000-00000000000a";
const SETOR_B = "4b400000-5555-4000-8000-00000000000b";
const AGENTE_A = "4b400000-1111-4000-8000-00000000000a";
const AGENTE_B = "4b400000-1111-4000-8000-00000000000b";
const VIEWER = "4b400000-1111-4000-8000-00000000000c";

function conversa(setor: string | null): { id: string; contato: string } {
  const id = randomUUID();
  const contato = randomUUID();
  sql(`insert into public.contacts (id, organization_id, display_name) values ('${contato}', '${ORG}', 'T4b ${id.slice(0, 8)}');
       insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, department_id)
       values ('${id}', '${ORG}', '${contato}', '${CANAL}', 'open', ${setor ? `'${setor}'` : "null"});`);
  return { id, contato };
}

/** Última linha da consulta executada com o JWT da pessoa. */
function como(userId: string, consulta: string): string {
  const out = sql(`set role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);
    ${consulta}`);
  return out.split("\n").pop() ?? "";
}

const atribuir = (c: string, para: string) =>
  `select count(*) from public.fn_conversation_assign('${ORG}', '${c}', '${para}', 'claim');`;

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${AGENTE_A}', 't4b-a@invariant.test'), ('${AGENTE_B}', 't4b-b@invariant.test'), ('${VIEWER}', 't4b-v@invariant.test')
      on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings)
      values ('${ORG}', 't4b-chamadores', 'T4b Inv', 'T4b', '{"visibility_mode":"all","department_isolation":{"enabled":true}}'::jsonb)
      on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${AGENTE_A}', '${ORG}', 'agent', now()), ('${AGENTE_B}', '${ORG}', 'agent', now()), ('${VIEWER}', '${ORG}', 'viewer', now())
      on conflict do nothing;
    insert into public.departments (id, organization_id, name) values ('${SETOR_A}', '${ORG}', 'A'), ('${SETOR_B}', '${ORG}', 'B')
      on conflict do nothing;
    insert into public.department_members (organization_id, department_id, user_id) values
      ('${ORG}', '${SETOR_A}', '${AGENTE_A}'), ('${ORG}', '${SETOR_B}', '${AGENTE_B}') on conflict do nothing;
    do $v$ begin
      insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
        values ('${CANAL}', '${ORG}', 't4b-inv', '\\x00'::bytea);
    exception when unique_violation then null; end $v$;
  `);
});

describe("CA-6 · nada referencia a assinatura antiga (RF-11)", () => {
  it("só existe a função de 3 argumentos", () => {
    expect(sql(`select string_agg(pg_get_function_identity_arguments(oid), ';') from pg_proc
      where proname = 'fn_can_view_conversation' and pronamespace = 'public'::regnamespace`)).toBe(
      "p_org uuid, p_assigned_to_user_id uuid, p_department_id uuid",
    );
  });

  it("toda chamada, em função e em policy, passa o setor (F5: plpgsql não registra dependência)", () => {
    // Cada chamada é recortada até o primeiro `)`: os argumentos são colunas, sem parênteses.
    const fontes = sql(`
      select regexp_replace(prosrc, '\\s+', ' ', 'g') from pg_proc
       where pronamespace = 'public'::regnamespace and proname <> 'fn_can_view_conversation' and prosrc like '%fn_can_view_conversation%'
      union all
      select regexp_replace(coalesce(qual,'') || ' ' || coalesce(with_check,''), '\\s+', ' ', 'g') from pg_policies
       where coalesce(qual,'') || coalesce(with_check,'') like '%fn_can_view_conversation%';`);
    const chamadas = [...fontes.matchAll(/fn_can_view_conversation\(([^)]*)\)/g)].map((m) => m[1]!);
    expect(chamadas.length).toBeGreaterThanOrEqual(8);
    expect(chamadas.filter((args) => !args.includes("department_id"))).toEqual([]);
  });

  it("os cinco dependentes seguem chamando a função", () => {
    const quem = sql(`
      select string_agg(n, ',' order by n) from (
        select proname::text as n from pg_proc where pronamespace = 'public'::regnamespace and proname <> 'fn_can_view_conversation' and prosrc like '%fn_can_view_conversation%'
        union select policyname::text from pg_policies where coalesce(qual,'') || coalesce(with_check,'') like '%fn_can_view_conversation%'
      ) x;`);
    for (const nome of ["fn_appointment_stamp", "fn_meet_action", "fn_reply_action", "fn_conversation_assign", "conversations_select", "tenant_isolation_ai_reply_drafts_all"]) {
      expect(quem.split(",")).toContain(nome);
    }
  });
});

describe("CA-3 · fn_conversation_assign (RF-9)", () => {
  it("o agent do setor B não atribui a si a conversa do setor A: zero linhas e o dono não muda", () => {
    const c = conversa(SETOR_A);
    expect(como(AGENTE_B, atribuir(c.id, AGENTE_B))).toBe("0");
    expect(sql(`select coalesce(assigned_to_user_id::text, 'sem dono') from public.conversations where id = '${c.id}'`)).toBe("sem dono");
  });

  it("controle: o agent do setor A atribui a si a conversa do setor A", () => {
    const c = conversa(SETOR_A);
    expect(como(AGENTE_A, atribuir(c.id, AGENTE_A))).toBe("1");
  });

  it("sem sessão de usuário (service_role) a atribuição segue como antes", () => {
    const c = conversa(SETOR_A);
    expect(sql(atribuir(c.id, AGENTE_B))).toBe("1");
  });
});

describe("RF-5 · mensagem e histórico exigem papel e conversa visível", () => {
  const mensagem = (c: { id: string; contato: string }) =>
    `insert into public.messages (id, organization_id, conversation_id, channel_session_id, contact_id, type, direction, status, body)
     values ('${randomUUID()}', '${ORG}', '${c.id}', '${CANAL}', '${c.contato}', 'text', 'outbound', 'sent', 't4b');`;

  it("o viewer não insere mensagem, nem na conversa sem setor", () => {
    const c = conversa(null);
    expect(() => como(VIEWER, mensagem(c))).toThrow(/row-level security/);
  });

  it("o agent do setor B não registra atribuição na conversa do setor A", () => {
    const c = conversa(SETOR_A);
    expect(() =>
      como(AGENTE_B, `insert into public.conversation_assignment_events (organization_id, conversation_id, reason) values ('${ORG}', '${c.id}', 'routing');`),
    ).toThrow(/row-level security/);
  });
});
