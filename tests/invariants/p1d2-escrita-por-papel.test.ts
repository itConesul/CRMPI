import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql, writeCountAs } from "./gov-helpers";

/**
 * P1d-2 DO PILOTO (migration 0279): quem escreve pela sessão (docs/piloto/p1d-lista.md; decisões do dono de 2026-12-16).
 *
 *  api_audit_log ........... nenhuma policy de escrita para `authenticated` (só o servidor audita); a leitura não muda.
 *  orders .................. INSERT/UPDATE herdam o contato (sem contato, só admin) com o interruptor ligado; desligado, como hoje.
 *  só o servidor escreve ... `FOR ALL` vira SELECT: ninguém escreve pela sessão, e a leitura continua para todo membro.
 *  a tela edita ............ followup_flow_pointers/versions e followup_enrollment_events: `manager` (o papel das rotas);
 *  piso de papel ........... o leitor que enxerga o contato deixa de escrever nas tabelas já restringidas por visibilidade
 *                            (o atendente continua escrevendo no que vê). Vale com o interruptor ligado E desligado.
 *
 * Namespace `0279aaaa`.
 */
const ORG = "0279aaaa-0000-4000-8000-000000000001";
const U = (n: number) => `0279aaaa-1111-4000-8000-00000000000${n}`;
const ADMIN = U(1), GER_A = U(2), GER_B = U(3), AG_A = U(4), AG_B = U(5), LEITOR = U(6);
const UNIT_A = "0279aaaa-6666-4000-8000-000000000001";
const UNIT_B = "0279aaaa-6666-4000-8000-000000000002";
const D_A = "0279aaaa-4444-4000-8000-000000000001";
const D_B = "0279aaaa-4444-4000-8000-000000000002";
const P_A = "0279aaaa-7777-4000-8000-000000000001";
const P_B = "0279aaaa-7777-4000-8000-000000000002";
const S_A = "0279aaaa-5555-4000-8000-000000000001";
const S_B = "0279aaaa-5555-4000-8000-000000000002";
const C_A = "0279aaaa-2222-4000-8000-000000000001";
const C_B = "0279aaaa-2222-4000-8000-000000000002";
const L_A = "0279aaaa-8888-4000-8000-000000000001";
const L_B = "0279aaaa-8888-4000-8000-000000000002";
const CONV_A = "0279aaaa-3333-4000-8000-000000000001";
const SESSAO = "0279aaaa-3333-4000-8000-0000000000aa";
const ENR = "0279aaaa-9999-4000-8000-000000000003";
const PTR = "0279aaaa-9999-4000-8000-000000000004";
const VER = "0279aaaa-9999-4000-8000-000000000005";

const n = (quem: string, tabela: string, filtro = "") =>
  countAs(quem, `select count(*) from public.${tabela} where organization_id = '${ORG}' ${filtro}`);
const noop = (quem: string, tabela: string) =>
  writeCountAs(quem, `update public.${tabela} set organization_id = organization_id where organization_id = '${ORG}'`);

function ligar(on: boolean): void {
  sql(
    on
      ? `update public.organizations set settings = jsonb_set(coalesce(settings,'{}'::jsonb), '{unit_access}', '{"enabled": true}'::jsonb) where id = '${ORG}'`
      : `update public.organizations set settings = coalesce(settings,'{}'::jsonb) - 'unit_access' where id = '${ORG}'`,
  );
}

/** Policies PERMISSIVAS de escrita que alcançam `authenticated` (direta ou por `public`) na tabela. */
const escritaPorPolicy = (tabela: string) =>
  Number(
    sql(`select count(*) from pg_policies where schemaname = 'public' and tablename = '${tabela}' and permissive = 'PERMISSIVE'
           and cmd in ('ALL', 'INSERT', 'UPDATE', 'DELETE') and (roles && array['authenticated', 'public']::name[])`),
  );
const leituraPorPolicy = (tabela: string) =>
  Number(
    sql(`select count(*) from pg_policies where schemaname = 'public' and tablename = '${tabela}' and permissive = 'PERMISSIVE'
           and cmd in ('ALL', 'SELECT') and (roles && array['authenticated', 'public']::name[])`),
  );

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${ADMIN}', 'p1d2-0@invariant.test'), ('${GER_A}', 'p1d2-1@invariant.test'),
      ('${GER_B}', 'p1d2-2@invariant.test'), ('${AG_A}', 'p1d2-3@invariant.test'), ('${AG_B}', 'p1d2-4@invariant.test'),
      ('${LEITOR}', 'p1d2-5@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'p1d2-inv', 'P1d2', 'P1d2', '{"visibility_mode": "all"}'::jsonb) on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${GER_A}', '${ORG}', 'manager', now()), ('${GER_B}', '${ORG}', 'manager', now()),
      ('${AG_A}', '${ORG}', 'agent', now()), ('${AG_B}', '${ORG}', 'agent', now()), ('${LEITOR}', '${ORG}', 'viewer', now())
      on conflict do nothing;
    insert into public.organization_units (id, organization_id, name) values ('${UNIT_A}', '${ORG}', 'A'), ('${UNIT_B}', '${ORG}', 'B') on conflict do nothing;
    insert into public.departments (id, organization_id, name, unit_id) values ('${D_A}', '${ORG}', 'DA', '${UNIT_A}'), ('${D_B}', '${ORG}', 'DB', '${UNIT_B}') on conflict do nothing;
    insert into public.department_members (organization_id, department_id, user_id) values
      ('${ORG}', '${D_A}', '${AG_A}'), ('${ORG}', '${D_B}', '${AG_B}') on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug, department_id) values
      ('${P_A}', '${ORG}', 'F A', 'p1d2-a', '${D_A}'), ('${P_B}', '${ORG}', 'F B', 'p1d2-b', '${D_B}') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${S_A}', '${ORG}', '${P_A}', 'Novo', 'novo', 1), ('${S_B}', '${ORG}', '${P_B}', 'Novo', 'novo', 1) on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name) values
      ('${C_A}', '${ORG}', 'P1D2-contato-a'), ('${C_B}', '${ORG}', 'P1D2-contato-b') on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, contact_id) values
      ('${L_A}', '${ORG}', '${P_A}', '${S_A}', 'la', '${C_A}'), ('${L_B}', '${ORG}', '${P_B}', '${S_B}', 'lb', '${C_B}') on conflict do nothing;
    insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values
      ('${ORG}', '${P_A}', '${AG_A}'), ('${ORG}', '${P_B}', '${AG_B}'), ('${ORG}', '${P_A}', '${LEITOR}') on conflict do nothing;
    insert into public.manager_units (organization_id, unit_id, user_id) values
      ('${ORG}', '${UNIT_A}', '${GER_A}'), ('${ORG}', '${UNIT_B}', '${GER_B}') on conflict do nothing;

    set session_replication_role = replica;
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, department_id, assigned_to_user_id) values
      ('${CONV_A}', '${ORG}', '${C_A}', '${SESSAO}', '${D_A}', '${AG_A}') on conflict do nothing;
    insert into public.lead_notes (organization_id, contact_id, headline, body) values ('${ORG}', '${C_A}', 'p1d2', 'p1d2');
    insert into public.lead_state (organization_id, contact_id) values ('${ORG}', '${C_A}') on conflict do nothing;
    insert into public.lead_checkpoints (organization_id, contact_id, conversation_id) values ('${ORG}', '${C_A}', '${CONV_A}');
    insert into public.crm_lead_reactivations (lead_id, organization_id, expires_at) values ('${L_A}', '${ORG}', now() + interval '1 day');
    insert into public.contact_field_proposals (organization_id, contact_id, conversation_id, campo, valor_proposto, expires_at) values
      ('${ORG}', '${C_A}', '${CONV_A}', 'email', 'a@p1d2.test', now() + interval '1 day');
    insert into public.demandas (organization_id, contact_id) values ('${ORG}', '${C_A}');
    insert into public.agent_cases (organization_id, conversation_id, title, summary, blocker) values ('${ORG}', '${CONV_A}', 't', 's', 'b');
    insert into public.followup_flow_pointers (id, organization_id, name) values ('${PTR}', '${ORG}', 'p1d2');
    insert into public.followup_flow_versions (id, organization_id, graph) values ('${VER}', '${ORG}', '{}'::jsonb);
    insert into public.followup_enrollments (id, organization_id, pointer_id, version_id, contact_id, current_node_id, conversation_id) values
      ('${ENR}', '${ORG}', '${PTR}', '${VER}', '${C_A}', 'n1', '${CONV_A}');
    insert into public.meta_templates (organization_id, waba_id, name, language, status, components, contract_hash) values
      ('${ORG}', 'w', 'p1d2', 'pt_BR', 'APPROVED', '[]'::jsonb, 'h');
    insert into public.orders (id, organization_id, external_id, external_provider, contact_id, status, total_cents, ordered_at) values
      ('0279aaaa-aaaa-4000-8000-000000000001', '${ORG}', 'p1d2-o-a', 'nuvemshop', '${C_A}', 'paid', 100, now()),
      ('0279aaaa-aaaa-4000-8000-000000000002', '${ORG}', 'p1d2-o-b', 'nuvemshop', '${C_B}', 'paid', 100, now()),
      ('0279aaaa-aaaa-4000-8000-000000000003', '${ORG}', 'p1d2-o-sem', 'nuvemshop', null, 'paid', 100, now());
  `);
});

const SO_O_SERVIDOR = [
  "api_audit_log", "meta_templates", "org_memory_entries", "org_memory_pointers", "org_memory_versions", "skill_activations",
  "storage_redaction_queue", "knowledge_searches", "channel_session_warmup", "nuvemshop_products",
];

describe("0279 · só o servidor escreve: a sessão não grava e a leitura continua", () => {
  it.each(SO_O_SERVIDOR)("%s: nenhuma policy permissiva de escrita para authenticated", (tabela) => {
    expect(escritaPorPolicy(tabela), tabela).toBe(0);
  });

  it.each(SO_O_SERVIDOR)("%s: a leitura por policy continua", (tabela) => {
    expect(leituraPorPolicy(tabela), tabela).toBeGreaterThanOrEqual(1);
  });

  it("meta_templates: todo membro lê o que há; ninguém, nem o admin, escreve pela sessão (ligado e desligado)", () => {
    for (const lig of [false, true]) {
      ligar(lig);
      for (const quem of [ADMIN, GER_A, AG_A, LEITOR]) {
        expect(n(quem, "meta_templates"), `leitura de ${quem}`).toBe(1);
        expect(noop(quem, "meta_templates"), `update de ${quem} lig=${lig}`).toBe(0);
        expect(writeCountAs(quem, `delete from public.meta_templates where organization_id = '${ORG}'`), `delete de ${quem} lig=${lig}`).toBe(0);
      }
    }
  });

  it("api_audit_log: o membro não grava linha de auditoria pela sessão", () => {
    expect(
      writeCountAs(AG_A, `insert into public.api_audit_log (organization_id, action) values ('${ORG}', 'p1d2.forjado')`),
    ).toBe(0);
  });
});

describe("0279 · a tela edita, com o papel da rota", () => {
  it("followup_flow_pointers e versions: manager e admin escrevem; atendente e leitor não; todos leem", () => {
    for (const tabela of ["followup_flow_pointers", "followup_flow_versions"]) {
      for (const quem of [ADMIN, GER_A, AG_A, LEITOR]) expect(n(quem, tabela), `${tabela} leitura de ${quem}`).toBe(1);
      expect(noop(AG_A, tabela), `${tabela} atendente`).toBe(0);
      expect(noop(LEITOR, tabela), `${tabela} leitor`).toBe(0);
      expect(noop(GER_A, tabela), `${tabela} gerente`).toBe(1);
      expect(noop(ADMIN, tabela), `${tabela} admin`).toBe(1);
    }
    const novo = (quem: string) =>
      writeCountAs(quem, `insert into public.followup_flow_pointers (organization_id, name) values ('${ORG}', 'novo-${quem.slice(-1)}')`);
    expect(novo(AG_A)).toBe(0);
    expect(novo(LEITOR)).toBe(0);
    expect(novo(GER_A)).toBe(1);
  });

  it("followup_enrollment_events: o gerente registra o evento do cancelamento; atendente e leitor não; ninguém edita nem apaga", () => {
    const evento = (quem: string) =>
      writeCountAs(quem, `insert into public.followup_enrollment_events (organization_id, enrollment_id, event_type) values ('${ORG}', '${ENR}', 'cancelled')`);
    expect(evento(GER_A)).toBe(1);
    expect(evento(AG_A)).toBe(0);
    expect(evento(LEITOR)).toBe(0);
    for (const quem of [ADMIN, GER_A]) {
      expect(noop(quem, "followup_enrollment_events"), `update ${quem}`).toBe(0);
      expect(writeCountAs(quem, `delete from public.followup_enrollment_events where organization_id = '${ORG}'`), `delete ${quem}`).toBe(0);
    }
  });
});

describe("0279 · orders: INSERT e UPDATE herdam o contato", () => {
  const pedido = (quem: string, ext: string, contato: string | null) =>
    writeCountAs(
      quem,
      `insert into public.orders (organization_id, external_id, external_provider, contact_id, status, total_cents, ordered_at)
       values ('${ORG}', '${ext}', 'nuvemshop', ${contato === null ? "null" : `'${contato}'`}, 'paid', 1, now())`,
    );

  it("DESLIGADO = como hoje: todo membro cria pedido de qualquer contato, e sem contato", () => {
    ligar(false);
    expect(pedido(AG_A, "off-b", C_B)).toBe(1);
    expect(pedido(AG_A, "off-sem", null)).toBe(1);
  });

  it("LIGADO: só no contato que a pessoa vê; sem contato, só o admin", () => {
    ligar(true);
    expect(pedido(AG_A, "on-a", C_A)).toBe(1);
    expect(pedido(AG_A, "on-b", C_B)).toBe(0);
    expect(pedido(GER_A, "on-ger-b", C_B)).toBe(0);
    expect(pedido(AG_A, "on-sem", null)).toBe(0);
    expect(pedido(GER_A, "on-ger-sem", null)).toBe(0);
    expect(pedido(ADMIN, "on-adm-sem", null)).toBe(1);
    expect(pedido(ADMIN, "on-adm-b", C_B)).toBe(1);
  });

  it("LIGADO: não se muda o pedido de contato para um contato que não se vê", () => {
    ligar(true);
    expect(writeCountAs(AG_A, `update public.orders set contact_id = '${C_B}' where external_id = 'p1d2-o-a'`)).toBe(0);
    expect(writeCountAs(AG_A, `update public.orders set status = 'paid' where external_id = 'p1d2-o-a'`)).toBe(1);
  });
});

describe("0279 · piso de papel: o leitor que vê o contato não escreve nas tabelas restringidas por visibilidade", () => {
  // Só entram no comportamento as que a sessão consegue escrever (GRANT): `lead_notes` é só leitura e `lead_checkpoints` só INSERT
  // (e já recusava o leitor), e `lead_state` só a coluna `next_action` (GRANT por coluna). As demais entram pelo catálogo, abaixo.
  const POR_CONTATO = ["crm_lead_reactivations", "contact_field_proposals", "demandas"];
  const TABELAS_COM_PISO = ["lead_notes", "lead_state", "lead_checkpoints", ...POR_CONTATO];

  for (const lig of [false, true]) {
    it(`interruptor ${lig ? "LIGADO" : "DESLIGADO"}: o atendente continua escrevendo no que vê; o leitor não`, () => {
      ligar(lig);
      for (const tabela of POR_CONTATO) {
        expect(noop(AG_A, tabela), `${tabela} atendente lig=${lig}`).toBe(1);
        expect(noop(LEITOR, tabela), `${tabela} leitor lig=${lig}`).toBe(0);
      }
      const proximaAcao = (quem: string) =>
        writeCountAs(quem, `update public.lead_state set next_action = next_action where organization_id = '${ORG}'`);
      expect(proximaAcao(AG_A), `lead_state atendente lig=${lig}`).toBe(1);
      expect(proximaAcao(LEITOR), `lead_state leitor lig=${lig}`).toBe(0);
      expect(noop(AG_A, "agent_cases"), `agent_cases atendente lig=${lig}`).toBe(1);
      expect(noop(LEITOR, "agent_cases"), `agent_cases leitor lig=${lig}`).toBe(0);
    });
  }

  it("followup_enrollments: o gerente escreve (a rota exige manager); o atendente e o leitor não", () => {
    ligar(false);
    expect(noop(GER_A, "followup_enrollments")).toBe(1);
    expect(noop(AG_A, "followup_enrollments")).toBe(0);
    expect(noop(LEITOR, "followup_enrollments")).toBe(0);
  });

  it("as policies restritivas existem para o INSERT, o UPDATE e o DELETE de cada tabela", () => {
    const tabelas = [...TABELAS_COM_PISO, "agent_cases", "agent_case_events", "demanda_conversas", "followup_enrollments"];
    for (const tabela of tabelas) {
      const achadas = sql(`select string_agg(cmd, ',' order by cmd) from pg_policies where schemaname = 'public' and tablename = '${tabela}'
                             and permissive = 'RESTRICTIVE' and policyname like '%piso_de_papel%'`);
      expect(achadas, tabela).toBe("DELETE,INSERT,UPDATE");
    }
  });
});
