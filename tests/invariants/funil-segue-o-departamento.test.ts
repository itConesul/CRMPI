import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql } from "./gov-helpers";

/**
 * Migration 0286 — regra do dono (2026-12-22): unidade de negócio → departamento → funil → número. Com o isolamento por
 * departamento ligado (e o acesso por unidade desligado, que é o piloto), atendente e leitor só veem os funis — e os negócios
 * deles — dos departamentos de que são membros. Gerente e admin veem a unidade de negócio inteira. Funil sem departamento segue
 * aberto. Isolamento desligado: nada muda. Prova as três cópias (fn_can_view_pipeline 2 e 3 args, fn_lead_visible_ctx) pela RLS.
 * Namespace `0286aaaa`.
 */
const ORG = "0286aaaa-0000-4000-8000-000000000001";
const ORG_OFF = "0286aaaa-0000-4000-8000-000000000002";
const U = (n: number) => `0286aaaa-1111-4000-8000-00000000000${n}`;
const ADMIN = U(1), GER = U(2), AG_PARA = U(3), VIEW_PARA = U(4), AG_FIN = U(5), AG_OFF = U(6);
const D_PARA = "0286aaaa-4444-4000-8000-000000000001";
const D_FIN = "0286aaaa-4444-4000-8000-000000000002";
const D_OFF = "0286aaaa-4444-4000-8000-000000000003";
const P = (n: number) => `0286aaaa-5555-4000-8000-00000000000${n}`;
const P_PARA = P(1), P_FIN = P(2), P_SEM = P(3), P_OFF = P(4);
const S = (n: number) => `0286aaaa-6666-4000-8000-00000000000${n}`;
const L = (n: number) => `0286aaaa-7777-4000-8000-00000000000${n}`;
const L_PARA = L(1), L_FIN = L(2), L_SEM = L(3), L_OFF = L(4);

const funil = (quem: string, id: string) => countAs(quem, `select count(*) from public.crm_pipelines where id = '${id}'`);
const negocio = (quem: string, id: string) => countAs(quem, `select count(*) from public.crm_leads where id = '${id}'`);
const tresArgs = (quem: string, org: string, p: string, d: string) =>
  countAs(quem, `select case when public.fn_can_view_pipeline('${org}', '${p}', '${d}') then 1 else 0 end`);
const ctx = (quem: string, p: string) =>
  countAs(
    quem,
    `select case when private_acesso.fn_lead_visible_ctx('${ORG}', '${p}', null, public.fn_user_role_in_org('${ORG}'),
       public.fn_unit_access_on('${ORG}'), 'all', auth.uid()) then 1 else 0 end`,
  );

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${ADMIN}', 'f286-1@invariant.test'), ('${GER}', 'f286-2@invariant.test'),
      ('${AG_PARA}', 'f286-3@invariant.test'), ('${VIEW_PARA}', 'f286-4@invariant.test'), ('${AG_FIN}', 'f286-5@invariant.test'),
      ('${AG_OFF}', 'f286-6@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'f286-on', 'F286', 'F286', '{"visibility_mode": "all", "department_isolation": {"enabled": true}}'::jsonb),
      ('${ORG_OFF}', 'f286-off', 'F286 off', 'F286 off', '{"visibility_mode": "all"}'::jsonb) on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${GER}', '${ORG}', 'manager', now()), ('${AG_PARA}', '${ORG}', 'agent', now()),
      ('${VIEW_PARA}', '${ORG}', 'viewer', now()), ('${AG_FIN}', '${ORG}', 'agent', now()), ('${AG_OFF}', '${ORG_OFF}', 'agent', now())
      on conflict do nothing;
    insert into public.departments (id, organization_id, name) values
      ('${D_PARA}', '${ORG}', 'Paralegal'), ('${D_FIN}', '${ORG}', 'Financeiro'), ('${D_OFF}', '${ORG_OFF}', 'Off') on conflict do nothing;
    insert into public.department_members (organization_id, department_id, user_id) values
      ('${ORG}', '${D_PARA}', '${AG_PARA}'), ('${ORG}', '${D_PARA}', '${VIEW_PARA}'), ('${ORG}', '${D_FIN}', '${AG_FIN}')
      on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug, department_id) values
      ('${P_PARA}', '${ORG}', 'Paralegal', 'f286-para', '${D_PARA}'), ('${P_FIN}', '${ORG}', 'Financeiro', 'f286-fin', '${D_FIN}'),
      ('${P_SEM}', '${ORG}', 'Sem depto', 'f286-sem', null), ('${P_OFF}', '${ORG_OFF}', 'Off', 'f286-off', '${D_OFF}')
      on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${S(1)}', '${ORG}', '${P_PARA}', 'E', 'etapa', 1000), ('${S(2)}', '${ORG}', '${P_FIN}', 'E', 'etapa', 1000),
      ('${S(3)}', '${ORG}', '${P_SEM}', 'E', 'etapa', 1000), ('${S(4)}', '${ORG_OFF}', '${P_OFF}', 'E', 'etapa', 1000) on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, tags) values
      ('${L_PARA}', '${ORG}', '${P_PARA}', '${S(1)}', 'Para', '{}'), ('${L_FIN}', '${ORG}', '${P_FIN}', '${S(2)}', 'Fin', '{}'),
      ('${L_SEM}', '${ORG}', '${P_SEM}', '${S(3)}', 'Sem', '{}'), ('${L_OFF}', '${ORG_OFF}', '${P_OFF}', '${S(4)}', 'Off', '{}')
      on conflict do nothing;
  `);
});

describe("0286 · isolamento LIGADO: o funil segue o departamento", () => {
  it("membro do departamento vê o funil e os negócios dele", () => {
    for (const quem of [AG_PARA, VIEW_PARA]) {
      expect(funil(quem, P_PARA), quem).toBe(1);
      expect(negocio(quem, L_PARA), quem).toBe(1);
      expect(ctx(quem, P_PARA), quem).toBe(1);
    }
  });

  it("quem é de outro departamento NÃO vê o funil nem os negócios (nas três cópias)", () => {
    for (const quem of [AG_PARA, VIEW_PARA]) {
      expect(funil(quem, P_FIN), quem).toBe(0);
      expect(negocio(quem, L_FIN), quem).toBe(0);
      expect(tresArgs(quem, ORG, P_FIN, D_FIN), quem).toBe(0);
      expect(ctx(quem, P_FIN), quem).toBe(0);
    }
    expect(funil(AG_FIN, P_PARA)).toBe(0);
    expect(funil(AG_FIN, P_FIN)).toBe(1);
  });

  it("gerente e admin veem a unidade de negócio inteira", () => {
    for (const quem of [ADMIN, GER]) for (const p of [P_PARA, P_FIN, P_SEM]) expect(funil(quem, p), `${quem} ${p}`).toBe(1);
    expect(negocio(GER, L_FIN)).toBe(1);
  });

  it("funil sem departamento segue aberto a todos", () => {
    for (const quem of [AG_PARA, AG_FIN, VIEW_PARA]) expect(negocio(quem, L_SEM), quem).toBe(1);
  });
});

describe("0286 · isolamento DESLIGADO", () => {
  it("nada muda: o atendente vê o funil mesmo sem ser membro do departamento dele", () => {
    expect(funil(AG_OFF, P_OFF)).toBe(1);
    expect(negocio(AG_OFF, L_OFF)).toBe(1);
  });
});
