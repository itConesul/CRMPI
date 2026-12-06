import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * A PREMISSA POR TRÁS DE `team/[user_id]/revoke` USAR O CLIENT ADMIN (spec #120, RF-7, CA-4b).
 *
 * A policy `push_subscriptions_own` é `user_id = auth.uid()`. Por isso um `admin`, com a sessão dele, **não apaga a
 * inscrição de outro membro**: o `delete` devolve 0 linhas, SEM erro, e a inscrição fica. Um desenho que só dissesse "apaga
 * as inscrições" passaria na revisão, passaria num teste com cliente falso e não faria nada em produção.
 *
 * Este arquivo mede isso no banco (sessão REAL: `authenticated` + claims). Se um dia a policy mudar e a sessão do admin
 * passar a bastar, o teste avisa que o desenho pode simplificar. Arquivo NOVO de propósito: `tests/invariants/**` existente
 * é congelado.
 */

const u = (n: number): string => `3a350000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ORG = u(1);
const ADMIN = u(10);
const MEMBRO = u(11);
const SUB_MEMBRO = u(20);
const SUB_ADMIN = u(21);

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${ADMIN}', 'prv-admin@invariant.test'), ('${MEMBRO}', 'prv-membro@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG}', 'prv-a', 'PRV A', 'PRV A') on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${MEMBRO}', '${ORG}', 'agent', now()) on conflict do nothing;
  `);
});

/** Recria as duas inscrições, para cada caso partir do mesmo estado. */
function semear(): void {
  sql(`
    delete from public.push_subscriptions where organization_id = '${ORG}';
    insert into public.push_subscriptions (id, organization_id, user_id, endpoint, p256dh, auth) values
      ('${SUB_MEMBRO}', '${ORG}', '${MEMBRO}', 'https://fcm.googleapis.com/fcm/send/prv-membro', 'p', 'a'),
      ('${SUB_ADMIN}', '${ORG}', '${ADMIN}', 'https://fcm.googleapis.com/fcm/send/prv-admin', 'p', 'a');`);
}

const restantes = (): string =>
  sql(`select coalesce(string_agg(id::text, ',' order by id), '') from public.push_subscriptions where organization_id = '${ORG}'`)
    .split("\n")
    .pop()!;

describe("a sessão do admin não apaga a inscrição de outro membro; o service_role apaga", () => {
  it("CONTROLE: o admin existe e é admin da organização", () => {
    const papel = sql(`select role from public.user_organizations where user_id = '${ADMIN}' and organization_id = '${ORG}'`);
    expect(papel.split("\n").pop()).toBe("admin");
  });

  it("como `authenticated` (JWT do admin): apaga 0 linhas, sem erro, e a inscrição do membro permanece", () => {
    semear();
    const saida = sql(`
      set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${ADMIN}"}', false);
      with apagadas as (
        delete from public.push_subscriptions where organization_id = '${ORG}' and user_id = '${MEMBRO}' returning 1
      ) select count(*) from apagadas;`);
    expect(saida.split("\n").pop(), "se a sessão do admin passou a apagar, a rota pode deixar de usar o client admin").toBe("0");
    expect(restantes()).toContain(SUB_MEMBRO);
  });

  it("como `service_role`: apaga a do membro e só ela", () => {
    semear();
    const saida = sql(`
      set role service_role;
      with apagadas as (
        delete from public.push_subscriptions where organization_id = '${ORG}' and user_id = '${MEMBRO}' returning 1
      ) select count(*) from apagadas;`);
    expect(saida.split("\n").pop()).toBe("1");
    expect(restantes()).toBe(SUB_ADMIN);
  });
});
