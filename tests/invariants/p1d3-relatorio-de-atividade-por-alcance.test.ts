import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql } from "./gov-helpers";

/**
 * P1d-3 DO PILOTO, D-2: `fn_activity_report` (security INVOKER, usada por `reports/activities/route.ts`) respeita o alcance.
 * A função lê `crm_lead_activities`, cuja policy de SELECT herda a visibilidade do card; invoker => a contagem de quem consulta só
 * soma atividade de negócio que ELE vê. Provado com o interruptor LIGADO (atendente/gerente de B não contam a atividade de A) e
 * DESLIGADO (todo membro conta tudo, como hoje). Namespace `0283aaaa`.
 */
const ORG = "0283aaaa-0000-4000-8000-000000000001";
const U = (n: number) => `0283aaaa-1111-4000-8000-00000000000${n}`;
const ADMIN = U(1), GER_A = U(2), GER_B = U(3), AG_A = U(4), AG_B = U(5);
const UNIT_A = "0283aaaa-6666-4000-8000-000000000001";
const UNIT_B = "0283aaaa-6666-4000-8000-000000000002";
const D_A = "0283aaaa-4444-4000-8000-000000000001";
const D_B = "0283aaaa-4444-4000-8000-000000000002";
const P_A = "0283aaaa-7777-4000-8000-000000000001";
const P_B = "0283aaaa-7777-4000-8000-000000000002";
const S_A = "0283aaaa-5555-4000-8000-000000000001";
const S_B = "0283aaaa-5555-4000-8000-000000000002";
const C_A = "0283aaaa-2222-4000-8000-000000000001";
const C_B = "0283aaaa-2222-4000-8000-000000000002";
const L_A = "0283aaaa-8888-4000-8000-000000000001";
const L_B = "0283aaaa-8888-4000-8000-000000000002";

/** Total que `fn_activity_report` devolve para quem consulta (2 atividades em A, 3 em B). */
const total = (quem: string) =>
  countAs(
    quem,
    `select (public.fn_activity_report('${ORG}', now() - interval '1 day', now() + interval '1 day', 'UTC', 50) ->> 'total')::int`,
  );
const ligar = (on: boolean) =>
  sql(
    on
      ? `update public.organizations set settings = jsonb_set(coalesce(settings,'{}'::jsonb), '{unit_access}', '{"enabled": true}'::jsonb) where id = '${ORG}'`
      : `update public.organizations set settings = coalesce(settings,'{}'::jsonb) - 'unit_access' where id = '${ORG}'`,
  );

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${ADMIN}', 'd2-0@invariant.test'), ('${GER_A}', 'd2-1@invariant.test'),
      ('${GER_B}', 'd2-2@invariant.test'), ('${AG_A}', 'd2-3@invariant.test'), ('${AG_B}', 'd2-4@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'd2-inv', 'D2', 'D2', '{"visibility_mode": "all"}'::jsonb) on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${GER_A}', '${ORG}', 'manager', now()), ('${GER_B}', '${ORG}', 'manager', now()),
      ('${AG_A}', '${ORG}', 'agent', now()), ('${AG_B}', '${ORG}', 'agent', now()) on conflict do nothing;
    insert into public.organization_units (id, organization_id, name) values ('${UNIT_A}', '${ORG}', 'A'), ('${UNIT_B}', '${ORG}', 'B') on conflict do nothing;
    insert into public.departments (id, organization_id, name, unit_id) values ('${D_A}', '${ORG}', 'DA', '${UNIT_A}'), ('${D_B}', '${ORG}', 'DB', '${UNIT_B}') on conflict do nothing;
    insert into public.department_members (organization_id, department_id, user_id) values
      ('${ORG}', '${D_A}', '${AG_A}'), ('${ORG}', '${D_B}', '${AG_B}') on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug, department_id) values
      ('${P_A}', '${ORG}', 'F A', 'd2-a', '${D_A}'), ('${P_B}', '${ORG}', 'F B', 'd2-b', '${D_B}') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${S_A}', '${ORG}', '${P_A}', 'Novo', 'novo', 1), ('${S_B}', '${ORG}', '${P_B}', 'Novo', 'novo', 1) on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name) values ('${C_A}', '${ORG}', 'D2-a'), ('${C_B}', '${ORG}', 'D2-b') on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, contact_id) values
      ('${L_A}', '${ORG}', '${P_A}', '${S_A}', 'la', '${C_A}'), ('${L_B}', '${ORG}', '${P_B}', '${S_B}', 'lb', '${C_B}') on conflict do nothing;
    insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values
      ('${ORG}', '${P_A}', '${AG_A}'), ('${ORG}', '${P_B}', '${AG_B}') on conflict do nothing;
    insert into public.manager_units (organization_id, unit_id, user_id) values
      ('${ORG}', '${UNIT_A}', '${GER_A}'), ('${ORG}', '${UNIT_B}', '${GER_B}') on conflict do nothing;
    insert into public.crm_lead_activities (organization_id, lead_id, contact_id, source_module, type) values
      ('${ORG}', '${L_A}', '${C_A}', 'test', 'note'), ('${ORG}', '${L_A}', '${C_A}', 'test', 'note'),
      ('${ORG}', '${L_B}', '${C_B}', 'test', 'note'), ('${ORG}', '${L_B}', '${C_B}', 'test', 'note'), ('${ORG}', '${L_B}', '${C_B}', 'test', 'note');
  `);
});

describe("D-2 · fn_activity_report respeita o alcance", () => {
  it("LIGADO: cada um conta só a atividade dos negócios que vê; o admin conta tudo", () => {
    ligar(true);
    expect(total(ADMIN)).toBe(5);
    expect(total(AG_A)).toBe(2);
    expect(total(GER_A)).toBe(2);
    expect(total(AG_B)).toBe(3);
    expect(total(GER_B)).toBe(3);
  });

  it("DESLIGADO: todo membro conta tudo, como hoje", () => {
    ligar(false);
    for (const quem of [ADMIN, GER_A, GER_B, AG_A, AG_B]) expect(total(quem), quem).toBe(5);
  });
});
