import { beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql } from "./gov-helpers";

/**
 * COM `unit_access` DESLIGADO, NADA MUDA (spec 263, CA-10): a regra nova não pode vazar com a chave desligada.
 *
 * Para cada papel (viewer, agent de um departamento, agent dono dos cards, manager, admin) × cada `visibility_mode` (all,
 * own_and_unassigned, own) × isolamento por departamento (desligado, ligado) × a chave `unit_access` AUSENTE e EXPLICITAMENTE
 * `false`, o conjunto de ids que a RLS entrega em contatos, cards, conversas, funis e etapas tem de ser IGUAL ao que a
 * `develop` entregava antes da 0262.
 *
 * "O que a develop entregava" não é lido das funções sob teste: está FIXADO aqui, num esquema `legacy_ref` com cópia das regras
 * anteriores (`fn_can_view_lead` de 2 argumentos e `fn_can_view_conversation` da 0257, o gerente vendo tudo) sobre uma cópia
 * crua das linhas. Funis, etapas e contatos eram visíveis a todo membro da organização — até a 0286, que, com o isolamento
 * ligado, restringe funis, etapas e cards de atendente e leitor aos seus departamentos (`legacy_ref.funil_no_setor`).
 *
 * Controle negativo: com a chave LIGADA o harness enxerga diferença (senão ele não provaria nada). Sabotagem registrada em
 * `docs/specs/sdd/263-unidades-departamentos-funis/03-testes.md`.
 * Namespace `0267aaaa`.
 */
const ORG = "0267aaaa-0000-4000-8000-000000000001";
const U = (n: number) => `0267aaaa-1111-4000-8000-00000000000${n}`;
const VIEWER = U(1), AGENT_DEPTO = U(2), AGENT_DONO = U(3), MANAGER = U(4), ADMIN = U(5);
const UNIT = "0267aaaa-6666-4000-8000-000000000001";
const D1 = "0267aaaa-4444-4000-8000-000000000001";
const D2 = "0267aaaa-4444-4000-8000-000000000002";
const P1 = "0267aaaa-7777-4000-8000-000000000001";
const P2 = "0267aaaa-7777-4000-8000-000000000002";
const E = (n: number) => `0267aaaa-5555-4000-8000-00000000000${n}`;
const L = (n: number) => `0267aaaa-8888-4000-8000-00000000000${n}`;
const C = (n: number) => `0267aaaa-2222-4000-8000-00000000000${n}`;
const V = (n: number) => `0267aaaa-9999-4000-8000-00000000000${n}`;
const CANAL = "0267aaaa-3333-4000-8000-000000000001";

const PAPEIS: Array<[string, string]> = [["viewer", VIEWER], ["agent do departamento", AGENT_DEPTO], ["agent dono", AGENT_DONO], ["manager", MANAGER], ["admin", ADMIN]];

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ${[VIEWER, AGENT_DEPTO, AGENT_DONO, MANAGER, ADMIN].map((id, i) => `('${id}', 'cd-${i}@invariant.test')`).join(", ")} on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values ('${ORG}', 'cd-inv', 'Chave desligada', 'Chave desligada') on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${VIEWER}', '${ORG}', 'viewer', now()), ('${AGENT_DEPTO}', '${ORG}', 'agent', now()), ('${AGENT_DONO}', '${ORG}', 'agent', now()),
      ('${MANAGER}', '${ORG}', 'manager', now()), ('${ADMIN}', '${ORG}', 'admin', now()) on conflict do nothing;
    insert into public.organization_units (id, organization_id, name) values ('${UNIT}', '${ORG}', 'U') on conflict do nothing;
    insert into public.departments (id, organization_id, name, unit_id) values ('${D1}', '${ORG}', 'D1', '${UNIT}'), ('${D2}', '${ORG}', 'D2', null) on conflict do nothing;
    insert into public.department_members (organization_id, department_id, user_id) values ('${ORG}', '${D1}', '${AGENT_DEPTO}') on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug, department_id) values ('${P1}', '${ORG}', 'P1', 'cd-1', '${D1}'), ('${P2}', '${ORG}', 'P2', 'cd-2', null) on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values ('${E(1)}', '${ORG}', '${P1}', 'N', 'novo', 1), ('${E(2)}', '${ORG}', '${P2}', 'N', 'novo', 1) on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name, created_by_user_id) values
      ${[1, 2, 3, 4].map((n) => `('${C(n)}', '${ORG}', 'CD-${n}', ${n === 4 ? `'${AGENT_DONO}'` : "null"})`).join(", ")} on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, contact_id, title, owner_user_id) values
      ('${L(1)}', '${ORG}', '${P1}', '${E(1)}', '${C(1)}', 'sem dono P1', null),
      ('${L(2)}', '${ORG}', '${P1}', '${E(1)}', '${C(2)}', 'do dono P1', '${AGENT_DONO}'),
      ('${L(3)}', '${ORG}', '${P2}', '${E(2)}', '${C(3)}', 'sem dono P2', null),
      ('${L(4)}', '${ORG}', '${P2}', '${E(2)}', null, 'do depto P2', '${AGENT_DEPTO}') on conflict do nothing;
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values ('${CANAL}', '${ORG}', 'cd-canal', decode('00', 'hex')) on conflict do nothing;
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, department_id, assigned_to_user_id) values
      ('${V(1)}', '${ORG}', '${C(1)}', '${CANAL}', 'open', '${D1}', null),
      ('${V(2)}', '${ORG}', '${C(2)}', '${CANAL}', 'open', '${D1}', null),
      ('${V(3)}', '${ORG}', '${C(3)}', '${CANAL}', 'open', '${D2}', null),
      ('${V(4)}', '${ORG}', '${C(4)}', '${CANAL}', 'open', null, null) on conflict do nothing;
    update public.conversations set assigned_to_user_id = '${AGENT_DONO}' where id = '${V(2)}';
    update public.conversations set assigned_to_user_id = '${AGENT_DEPTO}' where id = '${V(3)}';

    -- A REFERÊNCIA: as regras de antes da 0262, copiadas e fixadas, sobre uma cópia crua das linhas (sem RLS).
    drop schema if exists legacy_ref cascade;
    create schema legacy_ref;
    create table legacy_ref.leads as select id, organization_id, owner_user_id, pipeline_id from public.crm_leads where organization_id = '${ORG}';
    create table legacy_ref.convs as select id, organization_id, assigned_to_user_id, department_id from public.conversations where organization_id = '${ORG}';
    create table legacy_ref.pipelines as select id, department_id from public.crm_pipelines where id in ('${P1}', '${P2}');
    create table legacy_ref.stages as select id, pipeline_id from public.crm_stages where pipeline_id in ('${P1}', '${P2}');
    create table legacy_ref.contacts as select id from public.contacts where organization_id = '${ORG}';
    create function legacy_ref.can_view_lead(p_org uuid, p_owner uuid) returns boolean language sql stable security definer set search_path = public as $f$
      select case
        when public.fn_is_platform_admin() then true
        when public.fn_user_role_in_org(p_org) is null then false
        when public.fn_user_role_in_org(p_org) in ('viewer','manager','admin') then true
        when p_owner = auth.uid() then true
        else case coalesce((select settings->>'visibility_mode' from public.organizations where id = p_org), 'own_and_unassigned')
               when 'all' then true when 'own_and_unassigned' then p_owner is null else false end
      end $f$;
    create function legacy_ref.can_view_conversation(p_org uuid, p_assigned uuid, p_dept uuid) returns boolean language sql stable security definer set search_path = public as $f$
      select case when public.fn_is_platform_admin() then true else coalesce((
        select case
          when eu.papel is null then false
          when eu.papel in ('manager','admin') then true
          else (select case
              when eu.papel = 'viewer' then p_dept is null or not org.ligado
                   or exists (select 1 from public.department_members m where m.organization_id = p_org and m.department_id = p_dept and m.user_id = auth.uid())
              when p_assigned = auth.uid() then true
              when p_dept is not null and org.ligado
                   and not exists (select 1 from public.department_members m where m.organization_id = p_org and m.department_id = p_dept and m.user_id = auth.uid()) then false
              when org.modo = 'all' then true
              when org.modo = 'own_and_unassigned' then p_assigned is null
              else false end
            from (select coalesce(max(o.settings->>'visibility_mode'), 'own_and_unassigned') as modo,
                         coalesce(bool_or(o.settings #> '{department_isolation,enabled}' = 'true'::jsonb), false) as ligado
                    from public.organizations o where o.id = p_org) org)
        end from (select public.fn_user_role_in_org(p_org) as papel offset 0) eu), false) end $f$;
    -- 0286 (regra do dono, 2026-12-22): com o isolamento ligado, atendente e leitor só veem os funis dos seus departamentos (e os
    -- sem departamento). Escrita aqui à parte, sem chamar as funções sob teste.
    create function legacy_ref.funil_no_setor(p_org uuid, p_pipeline uuid) returns boolean language sql stable security definer set search_path = public as $f$
      select case
        when not coalesce((select o.settings #> '{department_isolation,enabled}' = 'true'::jsonb from public.organizations o where o.id = p_org), false) then true
        when public.fn_user_role_in_org(p_org) in ('manager','admin') then true
        else coalesce((select p.department_id is null
                              or exists (select 1 from public.department_members m where m.department_id = p.department_id and m.user_id = auth.uid())
                         from legacy_ref.pipelines p where p.id = p_pipeline), true)
      end $f$;
    grant usage on schema legacy_ref to authenticated;
    grant select on all tables in schema legacy_ref to authenticated;
    grant execute on all functions in schema legacy_ref to authenticated;
  `);
});

function configurar(modo: string, isolamento: boolean, unidade: "ausente" | "falso" | "ligado"): void {
  const settings = {
    visibility_mode: modo,
    department_isolation: { enabled: isolamento },
    ...(unidade === "falso" ? { unit_access: { enabled: false } } : unidade === "ligado" ? { unit_access: { enabled: true } } : {}),
  };
  sql(`update public.organizations set settings = '${JSON.stringify(settings)}'::jsonb where id = '${ORG}'`);
}

/** Os cinco conjuntos de ids: o que a RLS entrega, e o que a referência de antes diria — numa só consulta, como a pessoa. */
function conjuntos(userId: string): Record<string, { rls: string[]; antes: string[] }> {
  const arr = (q: string) => `(select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from (${q}) t)`;
  const out = sql(`
    set role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);
    select jsonb_build_object(
      'cards', jsonb_build_object('rls', ${arr(`select id from public.crm_leads where organization_id = '${ORG}'`)},
                                  'antes', ${arr(`select id from legacy_ref.leads where legacy_ref.can_view_lead(organization_id, owner_user_id) and legacy_ref.funil_no_setor(organization_id, pipeline_id)`)}),
      'conversas', jsonb_build_object('rls', ${arr(`select id from public.conversations where organization_id = '${ORG}'`)},
                                      'antes', ${arr(`select id from legacy_ref.convs where legacy_ref.can_view_conversation(organization_id, assigned_to_user_id, department_id)`)}),
      'funis', jsonb_build_object('rls', ${arr(`select id from public.crm_pipelines where id in ('${P1}', '${P2}')`)},
                                  'antes', ${arr(`select id from legacy_ref.pipelines where legacy_ref.funil_no_setor('${ORG}', id)`)}),
      'etapas', jsonb_build_object('rls', ${arr(`select id from public.crm_stages where organization_id = '${ORG}' and pipeline_id in ('${P1}', '${P2}')`)},
                                   'antes', ${arr(`select id from legacy_ref.stages where legacy_ref.funil_no_setor('${ORG}', pipeline_id)`)}),
      'contatos', jsonb_build_object('rls', ${arr(`select id from public.contacts where organization_id = '${ORG}' and display_name like 'CD-%'`)},
                                     'antes', ${arr(`select id from legacy_ref.contacts`)})
    )::text;
  `);
  return JSON.parse(lastLine(out));
}

describe("com unit_access DESLIGADO, a RLS entrega o que a develop entregava antes da 0262", () => {
  for (const modo of ["all", "own_and_unassigned", "own"]) {
    for (const isolamento of [false, true]) {
      for (const unidade of ["ausente", "falso"] as const) {
        it(`modo ${modo} · isolamento ${isolamento ? "ligado" : "desligado"} · chave ${unidade}: todo papel × cards, conversas, funis, etapas e contatos`, () => {
          configurar(modo, isolamento, unidade);
          for (const [nome, id] of PAPEIS) {
            const c = conjuntos(id);
            for (const [objeto, { rls, antes }] of Object.entries(c)) {
              expect(rls, `${nome} · ${objeto}`).toEqual(antes);
            }
          }
        });
      }
    }
  }

  it("controle: a referência não é vazia (o teste não passa por comparar vazio com vazio)", () => {
    configurar("all", false, "ausente");
    const c = conjuntos(ADMIN);
    expect(c.cards!.antes).toHaveLength(4);
    expect(c.conversas!.antes).toHaveLength(4);
    expect(c.funis!.antes).toHaveLength(2);
    expect(c.contatos!.antes).toHaveLength(4);
  });

  it("controle negativo: com a chave LIGADA o harness enxerga a diferença (agent sem acesso a funil perde cards e funis)", () => {
    configurar("all", true, "ligado");
    const c = conjuntos(AGENT_DEPTO);
    expect(c.funis!.rls).not.toEqual(c.funis!.antes);
    expect(c.cards!.rls).not.toEqual(c.cards!.antes);
    configurar("all", false, "ausente");
  });
});
