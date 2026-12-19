import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql } from "./gov-helpers";

/**
 * P1d-3 DO PILOTO (migration 0280), D-7: aviso da Central sem conversa de origem.
 *  - COM conversa: segue a visibilidade da conversa (já era assim).
 *  - SEM conversa e do tipo "operação": com o acesso por unidade DESLIGADO o gerente vê (como hoje); LIGADO, só o admin.
 *  - Tipo geral (sem ser de operação): continua da organização inteira.
 * Namespace `0282aaaa`.
 */
const ORG = "0282aaaa-0000-4000-8000-000000000001";
const U = (n: number) => `0282aaaa-1111-4000-8000-00000000000${n}`;
const ADMIN = U(1), GER = U(2), AG = U(3);
const I_OPERACAO = "0282aaaa-9999-4000-8000-000000000001";
const I_GERAL = "0282aaaa-9999-4000-8000-000000000002";

const aviso = (quem: string, id: string) => countAs(quem, `select count(*) from public.agent_inbox_items where id = '${id}'`);
const ligar = (on: boolean) =>
  sql(
    on
      ? `update public.organizations set settings = jsonb_set(coalesce(settings,'{}'::jsonb), '{unit_access}', '{"enabled": true}'::jsonb) where id = '${ORG}'`
      : `update public.organizations set settings = coalesce(settings,'{}'::jsonb) - 'unit_access' where id = '${ORG}'`,
  );

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${ADMIN}', 'd7-0@invariant.test'), ('${GER}', 'd7-1@invariant.test'), ('${AG}', 'd7-2@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values ('${ORG}', 'd7-inv', 'D7', 'D7') on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${GER}', '${ORG}', 'manager', now()), ('${AG}', '${ORG}', 'agent', now()) on conflict do nothing;
    insert into public.agent_inbox_items (id, organization_id, kind, severity, title, body) values
      ('${I_OPERACAO}', '${ORG}', 'message_send_stuck', 'warn', 'envio travado', 'x'),
      ('${I_GERAL}', '${ORG}', 'job_dead', 'info', 'geral', 'x') on conflict do nothing;
  `);
});

describe("D-7 · avisos de operação sem conversa", () => {
  it("DESLIGADO: o gerente vê o aviso de operação (como hoje); o atendente não", () => {
    ligar(false);
    expect(aviso(GER, I_OPERACAO)).toBe(1);
    expect(aviso(ADMIN, I_OPERACAO)).toBe(1);
    expect(aviso(AG, I_OPERACAO)).toBe(0);
  });

  it("LIGADO: só o admin vê; o gerente (de qualquer unidade) não", () => {
    ligar(true);
    expect(aviso(ADMIN, I_OPERACAO)).toBe(1);
    expect(aviso(GER, I_OPERACAO)).toBe(0);
    expect(aviso(AG, I_OPERACAO)).toBe(0);
  });

  it("o aviso de tipo geral segue da organização inteira, nas duas posições", () => {
    for (const on of [false, true]) {
      ligar(on);
      for (const quem of [ADMIN, GER, AG]) expect(aviso(quem, I_GERAL), `on=${on} ${quem}`).toBe(1);
    }
  });
});
