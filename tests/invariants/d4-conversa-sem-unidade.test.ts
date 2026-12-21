import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql } from "./gov-helpers";

/**
 * D-4 DO PILOTO (migration 0285): com o acesso por unidade ligado, a conversa sem departamento, ou de departamento sem unidade,
 * é só do admin. Decisão do dono em 2026-12-14 (docs/piloto/hierarquia-e-acesso.md, 7.0 item 1). Antes, ela aparecia a todo
 * gerente e, pelo modo de visibilidade, a todo atendente e leitor de qualquer unidade, e abria o contato junto.
 *
 * Prova as duas cópias da regra (a principal, pela policy de `conversations`, e a com contexto, `fn_conv_visible_ctx`) e o
 * interruptor DESLIGADO (nada muda). Namespace `0285aaaa`.
 */
const ORG = "0285aaaa-0000-4000-8000-000000000001";
const ORG_OFF = "0285aaaa-0000-4000-8000-000000000002";
const U = (n: number) => `0285aaaa-1111-4000-8000-00000000000${n}`;
const ADMIN = U(1), GER_A = U(2), AG_A = U(3), VIEW_A = U(4), AG_OFF = U(5), GER_OFF = U(6);
const UNIT_A = "0285aaaa-6666-4000-8000-000000000001";
const D_A = "0285aaaa-4444-4000-8000-000000000001";
const D_SEM_UNIDADE = "0285aaaa-4444-4000-8000-000000000002";
const D_OFF = "0285aaaa-4444-4000-8000-000000000003";
const SESSAO = "0285aaaa-5555-4000-8000-000000000001";
const SESSAO_OFF = "0285aaaa-5555-4000-8000-000000000002";
const C = (n: number) => `0285aaaa-2222-4000-8000-00000000000${n}`;
const V = (n: number) => `0285aaaa-3333-4000-8000-00000000000${n}`;
// conversas da org LIGADA
const CONV_DE_A = V(1), CONV_SEM_DEPTO = V(2), CONV_DEPTO_SEM_UNIDADE = V(3), CONV_SEM_DEPTO_DO_AG = V(4);
// conversa da org DESLIGADA
const CONV_OFF = V(5);

const conversa = (quem: string, id: string) => countAs(quem, `select count(*) from public.conversations where id = '${id}'`);
const contato = (quem: string, id: string) => countAs(quem, `select count(*) from public.contacts where id = '${id}'`);
// A cópia com contexto recebe os campos da conversa por parâmetro (é assim que as listas a chamam). Lida pela sessão a conversa já
// some pela RLS, então os campos vêm daqui, literais.
const CAMPOS: Record<string, { dept: string | null; dono: string | null }> = {};
const copiaCtx = (quem: string, id: string) => {
  const { dept, dono } = CAMPOS[id]!;
  const lit = (v: string | null) => (v === null ? "null::uuid" : `'${v}'::uuid`);
  return countAs(
    quem,
    `select case when private_acesso.fn_conv_visible_ctx('${ORG}', ${lit(dono)}, ${lit(dept)},
        public.fn_user_role_in_org('${ORG}'), public.fn_unit_access_on('${ORG}'), true, 'all', auth.uid()) then 1 else 0 end`,
  );
};
CAMPOS[CONV_SEM_DEPTO] = { dept: null, dono: null };
CAMPOS[CONV_DEPTO_SEM_UNIDADE] = { dept: D_SEM_UNIDADE, dono: null };
CAMPOS[CONV_SEM_DEPTO_DO_AG] = { dept: null, dono: AG_A };


beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${ADMIN}', 'd4-1@invariant.test'), ('${GER_A}', 'd4-2@invariant.test'),
      ('${AG_A}', 'd4-3@invariant.test'), ('${VIEW_A}', 'd4-4@invariant.test'), ('${AG_OFF}', 'd4-5@invariant.test'),
      ('${GER_OFF}', 'd4-6@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'd4-on', 'D4', 'D4', '{"visibility_mode": "all", "department_isolation": {"enabled": true}, "unit_access": {"enabled": true}}'::jsonb),
      ('${ORG_OFF}', 'd4-off', 'D4 off', 'D4 off', '{"visibility_mode": "all", "department_isolation": {"enabled": true}}'::jsonb)
      on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${GER_A}', '${ORG}', 'manager', now()), ('${AG_A}', '${ORG}', 'agent', now()),
      ('${VIEW_A}', '${ORG}', 'viewer', now()), ('${AG_OFF}', '${ORG_OFF}', 'agent', now()), ('${GER_OFF}', '${ORG_OFF}', 'manager', now())
      on conflict do nothing;
    insert into public.organization_units (id, organization_id, name) values ('${UNIT_A}', '${ORG}', 'A') on conflict do nothing;
    insert into public.departments (id, organization_id, name, unit_id) values
      ('${D_A}', '${ORG}', 'DA', '${UNIT_A}'), ('${D_SEM_UNIDADE}', '${ORG}', 'D sem unidade', null),
      ('${D_OFF}', '${ORG_OFF}', 'D off', null) on conflict do nothing;
    insert into public.department_members (organization_id, department_id, user_id) values
      ('${ORG}', '${D_A}', '${AG_A}'), ('${ORG}', '${D_SEM_UNIDADE}', '${AG_A}'), ('${ORG}', '${D_A}', '${VIEW_A}'),
      ('${ORG}', '${D_SEM_UNIDADE}', '${VIEW_A}'), ('${ORG_OFF}', '${D_OFF}', '${AG_OFF}') on conflict do nothing;
    insert into public.manager_units (organization_id, unit_id, user_id) values ('${ORG}', '${UNIT_A}', '${GER_A}') on conflict do nothing;
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values
      ('${SESSAO}', '${ORG}', 'd4-on', '\\x00'::bytea), ('${SESSAO_OFF}', '${ORG_OFF}', 'd4-off', '\\x00'::bytea) on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name) values
      ('${C(1)}', '${ORG}', 'D4 de A'), ('${C(2)}', '${ORG}', 'D4 sem depto'), ('${C(3)}', '${ORG}', 'D4 depto sem unidade'),
      ('${C(4)}', '${ORG}', 'D4 sem depto do atendente'), ('${C(5)}', '${ORG_OFF}', 'D4 off') on conflict do nothing;
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, department_id, assigned_to_user_id) values
      ('${CONV_DE_A}', '${ORG}', '${C(1)}', '${SESSAO}', 'open', '${D_A}', null),
      ('${CONV_SEM_DEPTO}', '${ORG}', '${C(2)}', '${SESSAO}', 'open', null, null),
      ('${CONV_DEPTO_SEM_UNIDADE}', '${ORG}', '${C(3)}', '${SESSAO}', 'open', '${D_SEM_UNIDADE}', null),
      ('${CONV_SEM_DEPTO_DO_AG}', '${ORG}', '${C(4)}', '${SESSAO}', 'open', null, '${AG_A}'),
      ('${CONV_OFF}', '${ORG_OFF}', '${C(5)}', '${SESSAO_OFF}', 'open', null, null) on conflict do nothing;
  `);
});

describe("D-4 · interruptor LIGADO", () => {
  it("a conversa de departamento com unidade segue como antes: gerente da unidade, atendente e leitor do departamento", () => {
    for (const quem of [ADMIN, GER_A, AG_A, VIEW_A]) expect(conversa(quem, CONV_DE_A), quem).toBe(1);
  });

  it("conversa sem departamento, ou de departamento sem unidade, é só do admin (nas duas cópias da regra)", () => {
    for (const id of [CONV_SEM_DEPTO, CONV_DEPTO_SEM_UNIDADE, CONV_SEM_DEPTO_DO_AG]) {
      expect(conversa(ADMIN, id), `admin ${id}`).toBe(1);
      for (const quem of [GER_A, AG_A, VIEW_A]) {
        expect(conversa(quem, id), `principal ${quem} ${id}`).toBe(0);
        expect(copiaCtx(quem, id), `ctx ${quem} ${id}`).toBe(0);
      }
    }
  });

  it("o contato que só tinha essa conversa deixa de abrir para quem não é admin", () => {
    expect(contato(ADMIN, C(2))).toBe(1);
    expect(contato(AG_A, C(2))).toBe(0);
    expect(contato(AG_A, C(1))).toBe(1);
  });
});

describe("D-4 · interruptor DESLIGADO", () => {
  it("nada muda: a conversa sem departamento segue visível pelo modo, e o gerente vê tudo", () => {
    expect(conversa(AG_OFF, CONV_OFF)).toBe(1);
    expect(conversa(GER_OFF, CONV_OFF)).toBe(1);
  });
});
