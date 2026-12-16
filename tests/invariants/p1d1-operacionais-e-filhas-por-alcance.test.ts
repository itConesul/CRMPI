import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql, writeCountAs as escreverComo } from "./gov-helpers";

/**
 * O gatilho `fn_validate_activity_lead_org` já recusava (com `lead_not_found`) a atividade de um negócio que a pessoa não enxerga
 * (ele lê `crm_leads` pela RLS). Para este arquivo, recusar por esse RAISE ou pela policy é a mesma coisa: 0 linhas gravadas.
 */
function writeCountAs(userId: string, dml: string): number {
  try {
    return escreverComo(userId, dml);
  } catch (err) {
    if (String(err).includes("lead_not_found")) return 0;
    throw err;
  }
}

/**
 * P1d-1 DO PILOTO (migration 0277): as tabelas operacionais e as filhas do atendimento que estavam abertas a qualquer membro
 * (docs/piloto/p1d-lista.md; decisões do dono de 2026-12-16).
 *
 *  OPERACIONAIS
 *   send_ledger ................ só o servidor lê e escreve (nenhuma tela a lê com a sessão): a sessão não alcança nada, ligado ou não.
 *   llm_calls, ai_agent_runs ... DESLIGADO como hoje; LIGADO SÓ o admin (decisão do dono, 2026-12-16: o gerente não lê, porque `llm_calls`
 *                                guarda trecho de conversa sem filtro de unidade; o atendente não lê nem a execução da conversa que vê).
 *   before_send_traces, cron_jobs  herdam o CONTATO (a tela de retenção e a fila de follow-ups continuam); linha sem contato: só admin ligado.
 *   Nenhuma escreve pela sessão, salvo o INSERT de `cron_jobs` do follow-up autorizado (agent+, contato visível).
 *  FILHAS DO ATENDIMENTO
 *   crm_lead_scores, crm_lead_risk_states ... herdam o negócio.   Escrita: só o servidor.
 *   lead_state_transitions e job_queue NÃO têm GRANT a `authenticated`: já estão fechadas pelo privilégio, e este arquivo vigia que
 *   ninguém devolva o GRANT (com a policy de organização ainda ali, isso as abriria a todo membro).
 *  ESCRITA POR MEMBRO
 *   crm_lead_activities e crm_lead_links: papel agent+ e negócio visível (ligado); leitor não escreve em nenhuma posição do interruptor.
 *
 * Cada caso LIGADO existe porque o vazamento foi PROVADO antes da correção (este arquivo reprovava no baseline sem a 0277).
 * Namespace `0277aaaa`.
 */
const ORG = "0277aaaa-0000-4000-8000-000000000001";
const U = (n: number) => `0277aaaa-1111-4000-8000-00000000000${n}`;
const ADMIN = U(1), GER_A = U(2), GER_B = U(3), AG_A = U(4), AG_B = U(5), LEITOR = U(6);
const UNIT_A = "0277aaaa-6666-4000-8000-000000000001";
const UNIT_B = "0277aaaa-6666-4000-8000-000000000002";
const D_A = "0277aaaa-4444-4000-8000-000000000001";
const D_B = "0277aaaa-4444-4000-8000-000000000002";
const P_A = "0277aaaa-7777-4000-8000-000000000001";
const P_B = "0277aaaa-7777-4000-8000-000000000002";
const S_A = "0277aaaa-5555-4000-8000-000000000001";
const S_B = "0277aaaa-5555-4000-8000-000000000002";
const C_A = "0277aaaa-2222-4000-8000-000000000001";
const C_B = "0277aaaa-2222-4000-8000-000000000002";
const L_A = "0277aaaa-8888-4000-8000-000000000001";
const L_B = "0277aaaa-8888-4000-8000-000000000002";
const CONV_A = "0277aaaa-3333-4000-8000-000000000001";
const SESSAO = "0277aaaa-3333-4000-8000-0000000000aa";
const AGENTE = "0277aaaa-9999-4000-8000-000000000001";
const VERSAO = "0277aaaa-9999-4000-8000-000000000002";

const n = (quem: string, tabela: string, filtro = "") =>
  countAs(quem, `select count(*) from public.${tabela} where organization_id = '${ORG}' ${filtro}`);
const TODOS = [ADMIN, GER_A, GER_B, AG_A, AG_B, LEITOR];

function ligar(on: boolean): void {
  sql(
    on
      ? `update public.organizations set settings = jsonb_set(coalesce(settings,'{}'::jsonb), '{unit_access}', '{"enabled": true}'::jsonb) where id = '${ORG}'`
      : `update public.organizations set settings = coalesce(settings,'{}'::jsonb) - 'unit_access' where id = '${ORG}'`,
  );
}

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${ADMIN}', 'p1d-0@invariant.test'), ('${GER_A}', 'p1d-1@invariant.test'),
      ('${GER_B}', 'p1d-2@invariant.test'), ('${AG_A}', 'p1d-3@invariant.test'), ('${AG_B}', 'p1d-4@invariant.test'),
      ('${LEITOR}', 'p1d-5@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'p1d-inv', 'P1d', 'P1d', '{"visibility_mode": "all"}'::jsonb) on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${GER_A}', '${ORG}', 'manager', now()), ('${GER_B}', '${ORG}', 'manager', now()),
      ('${AG_A}', '${ORG}', 'agent', now()), ('${AG_B}', '${ORG}', 'agent', now()), ('${LEITOR}', '${ORG}', 'viewer', now())
      on conflict do nothing;
    insert into public.organization_units (id, organization_id, name) values ('${UNIT_A}', '${ORG}', 'A'), ('${UNIT_B}', '${ORG}', 'B') on conflict do nothing;
    insert into public.departments (id, organization_id, name, unit_id) values ('${D_A}', '${ORG}', 'DA', '${UNIT_A}'), ('${D_B}', '${ORG}', 'DB', '${UNIT_B}') on conflict do nothing;
    insert into public.department_members (organization_id, department_id, user_id) values
      ('${ORG}', '${D_A}', '${AG_A}'), ('${ORG}', '${D_B}', '${AG_B}') on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug, department_id) values
      ('${P_A}', '${ORG}', 'F A', 'p1d-a', '${D_A}'), ('${P_B}', '${ORG}', 'F B', 'p1d-b', '${D_B}') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${S_A}', '${ORG}', '${P_A}', 'Novo', 'novo', 1), ('${S_B}', '${ORG}', '${P_B}', 'Novo', 'novo', 1) on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name) values
      ('${C_A}', '${ORG}', 'P1D-contato-a'), ('${C_B}', '${ORG}', 'P1D-contato-b') on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, contact_id) values
      ('${L_A}', '${ORG}', '${P_A}', '${S_A}', 'la', '${C_A}'), ('${L_B}', '${ORG}', '${P_B}', '${S_B}', 'lb', '${C_B}') on conflict do nothing;
    insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values
      ('${ORG}', '${P_A}', '${AG_A}'), ('${ORG}', '${P_B}', '${AG_B}'), ('${ORG}', '${P_A}', '${LEITOR}') on conflict do nothing;
    insert into public.manager_units (organization_id, unit_id, user_id) values
      ('${ORG}', '${UNIT_A}', '${GER_A}'), ('${ORG}', '${UNIT_B}', '${GER_B}') on conflict do nothing;

    -- Linhas de tabelas cujos pais (job, sessão de canal, agente) não interessam ao que se mede: sem a checagem de FK, só aqui.
    set session_replication_role = replica;
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, department_id, assigned_to_user_id) values
      ('${CONV_A}', '${ORG}', '${C_A}', '${SESSAO}', '${D_A}', '${AG_A}') on conflict do nothing;
    insert into public.crm_lead_scores (lead_id, organization_id) values ('${L_A}', '${ORG}'), ('${L_B}', '${ORG}') on conflict do nothing;
    insert into public.crm_lead_risk_states (lead_id, organization_id, bucket, since, cold_hours) values
      ('${L_A}', '${ORG}', 'em_dia', now(), 1), ('${L_B}', '${ORG}', 'em_dia', now(), 1) on conflict do nothing;
    insert into public.llm_calls (organization_id, provider, model) values ('${ORG}', 'p1d', 'p1d');
    insert into public.ai_agent_runs (organization_id, agent_id, agent_version_id, conversation_id) values
      ('${ORG}', '${AGENTE}', '${VERSAO}', null), ('${ORG}', '${AGENTE}', '${VERSAO}', '${CONV_A}');
    insert into public.before_send_traces (organization_id, job_id, channel_session_id, trace, contact_id) values
      ('${ORG}', gen_random_uuid(), '${SESSAO}', '{}'::jsonb, '${C_A}'), ('${ORG}', gen_random_uuid(), '${SESSAO}', '{}'::jsonb, '${C_B}'),
      ('${ORG}', gen_random_uuid(), '${SESSAO}', '{}'::jsonb, null);
    insert into public.send_ledger (organization_id, job_id, seq, body_hash) values ('${ORG}', gen_random_uuid(), 1, 'p1d');
    insert into public.cron_jobs (organization_id, contact_id, kind, job_kind, next_run_at) values
      ('${ORG}', '${C_A}', 'at', 'followup_turn', now()), ('${ORG}', '${C_B}', 'at', 'followup_turn', now());
  `);
});

describe("0277 · DESLIGADO = como hoje (menos o que nunca foi da sessão)", () => {
  beforeAll(() => ligar(false));

  it("filhas do atendimento: todo membro lê tudo, como antes", () => {
    for (const quem of TODOS) {
      expect(n(quem, "crm_lead_scores"), `scores de ${quem}`).toBe(2);
      expect(n(quem, "crm_lead_risk_states"), `risco de ${quem}`).toBe(2);
    }
  });

  it("operacionais com leitura legítima: todo membro lê, como antes (llm_calls, before_send_traces, cron_jobs)", () => {
    for (const quem of TODOS) {
      expect(n(quem, "llm_calls"), `llm_calls de ${quem}`).toBe(1);
      expect(n(quem, "before_send_traces"), `traces de ${quem}`).toBe(3);
      expect(n(quem, "cron_jobs"), `cron_jobs de ${quem}`).toBe(2);
    }
  });

  it("ai_agent_runs DESLIGADO = como hoje: o admin e o gerente leem as duas; o atendente, a da conversa que vê; o leitor, a da conversa que vê", () => {
    expect(n(ADMIN, "ai_agent_runs")).toBe(2);
    expect(n(GER_A, "ai_agent_runs")).toBe(2);
    expect(n(AG_A, "ai_agent_runs")).toBe(1);
    expect(n(LEITOR, "ai_agent_runs")).toBe(1);
  });

  it("send_ledger: a sessão não alcança nada nem desligado (ninguém a lê pela sessão)", () => {
    for (const quem of TODOS) expect(n(quem, "send_ledger"), `send_ledger de ${quem}`).toBe(0);
  });

  it("o atendente ainda escreve atividade em negócio qualquer; o leitor não escreve nunca", () => {
    expect(writeCountAs(AG_A, `insert into public.crm_lead_activities (organization_id, lead_id, source_module, type) values ('${ORG}', '${L_B}', 'p1d', 'p1d_off')`)).toBe(1);
    expect(writeCountAs(LEITOR, `insert into public.crm_lead_activities (organization_id, lead_id, source_module, type) values ('${ORG}', '${L_A}', 'p1d', 'p1d_off_leitor')`)).toBe(0);
  });
});

describe("0277 · LIGADO: filhas do atendimento seguem o contato e o negócio", () => {
  beforeAll(() => ligar(true));

  it("score e estado de risco seguem o NEGÓCIO", () => {
    for (const tabela of ["crm_lead_scores", "crm_lead_risk_states"]) {
      expect(n(ADMIN, tabela), `${tabela} do admin`).toBe(2);
      for (const quem of [GER_A, GER_B, AG_A, AG_B, LEITOR]) expect(n(quem, tabela), `${tabela} de ${quem}`).toBe(1);
      expect(n(AG_A, tabela, `and lead_id = '${L_B}'`), `${tabela}: atendente de A no negócio de B`).toBe(0);
      expect(n(GER_A, tabela, `and lead_id = '${L_B}'`), `${tabela}: gerente de A no negócio de B`).toBe(0);
    }
  });

  it("a sessão nunca escreve nelas (nem o admin): é do servidor", () => {
    for (const quem of [ADMIN, GER_A, AG_A]) {
      expect(writeCountAs(quem, `update public.crm_lead_scores set organization_id = organization_id where organization_id = '${ORG}'`), `score ${quem}`).toBe(0);
      expect(writeCountAs(quem, `delete from public.crm_lead_risk_states where organization_id = '${ORG}'`), `risco ${quem}`).toBe(0);
    }
    expect(writeCountAs(AG_A, `insert into public.crm_lead_scores (lead_id, organization_id) values (gen_random_uuid(), '${ORG}')`)).toBe(0);
  });
});

describe("0277 · LIGADO: operacionais", () => {
  beforeAll(() => ligar(true));

  it("llm_calls: SÓ o admin lê (o gerente não)", () => {
    expect(n(ADMIN, "llm_calls")).toBe(1);
    expect(n(GER_A, "llm_calls")).toBe(0);
    expect(n(GER_B, "llm_calls")).toBe(0);
    expect(n(AG_A, "llm_calls")).toBe(0);
    expect(n(LEITOR, "llm_calls")).toBe(0);
  });

  it("ai_agent_runs: SÓ o admin lê; nem o gerente, nem o atendente na execução da conversa que ele vê", () => {
    expect(n(ADMIN, "ai_agent_runs")).toBe(2);
    expect(n(AG_A, "ai_agent_runs", `and conversation_id = '${CONV_A}'`), "atendente na execução da conversa dele").toBe(0);
    expect(n(AG_A, "ai_agent_runs")).toBe(0);
    expect(n(LEITOR, "ai_agent_runs")).toBe(0);
    expect(n(GER_A, "ai_agent_runs")).toBe(0);
    expect(n(GER_B, "ai_agent_runs")).toBe(0);
  });

  it("before_send_traces e cron_jobs herdam o contato; a linha sem contato é só do admin", () => {
    expect(n(ADMIN, "before_send_traces")).toBe(3);
    expect(n(AG_A, "before_send_traces")).toBe(1);
    expect(n(GER_A, "before_send_traces")).toBe(1);
    expect(n(GER_B, "before_send_traces", `and contact_id = '${C_A}'`)).toBe(0);
    expect(n(AG_A, "before_send_traces", "and contact_id is null")).toBe(0);
    expect(n(ADMIN, "cron_jobs")).toBe(2);
    expect(n(AG_A, "cron_jobs")).toBe(1);
    expect(n(AG_A, "cron_jobs", `and contact_id = '${C_B}'`)).toBe(0);
    expect(n(GER_B, "cron_jobs", `and contact_id = '${C_A}'`)).toBe(0);
  });

  it("send_ledger: nem o admin lê pela sessão (service_role lê)", () => {
    for (const quem of TODOS) expect(n(quem, "send_ledger"), `send_ledger de ${quem}`).toBe(0);
  });

  it("job_queue e lead_state_transitions: o GRANT a authenticated continua ausente (é ele que as fecha)", () => {
    for (const tabela of ["job_queue", "lead_state_transitions"]) {
      for (const priv of ["select", "insert", "update", "delete"]) {
        expect(sql(`select has_table_privilege('authenticated', 'public.${tabela}', '${priv}')`), `${tabela} ${priv}`).toBe("f");
      }
    }
  });

  it("nenhuma escreve pela sessão, em nenhuma posição do interruptor", () => {
    // `ai_agent_runs` tem GRANT de escrita: é a policy que a fecha. As demais não têm (o GRANT ausente é o que as fecha; vigiado aqui).
    for (const lig of [true, false]) {
      ligar(lig);
      for (const quem of [ADMIN, GER_A, AG_A]) {
        expect(writeCountAs(quem, `delete from public.ai_agent_runs where organization_id = '${ORG}'`), `delete ai_agent_runs ${quem} lig=${lig}`).toBe(0);
        expect(writeCountAs(quem, `update public.ai_agent_runs set organization_id = organization_id where organization_id = '${ORG}'`), `update ai_agent_runs ${quem} lig=${lig}`).toBe(0);
      }
    }
    ligar(true);
    for (const [tabela, privs] of [
      ["llm_calls", ["insert", "update", "delete"]],
      ["before_send_traces", ["insert", "update", "delete"]],
      ["send_ledger", ["insert", "update", "delete"]],
      ["cron_jobs", ["update", "delete"]],
    ] as const) {
      for (const priv of privs) {
        expect(sql(`select has_table_privilege('authenticated', 'public.${tabela}', '${priv}')`), `${tabela} ${priv}`).toBe("f");
      }
    }
  });

  it("FLUXO LEGÍTIMO: o atendente agenda o retorno autorizado de um contato que vê (cron_jobs INSERT), e não o de contato que não vê", () => {
    const inserir = (contato: string) =>
      `insert into public.cron_jobs (organization_id, contact_id, kind, job_kind, next_run_at, payload) values ('${ORG}', '${contato}', 'at', 'followup_turn', now(), '{"source":"reactivation"}'::jsonb)`;
    expect(writeCountAs(AG_A, inserir(C_A))).toBe(1);
    expect(writeCountAs(AG_A, inserir(C_B))).toBe(0);
    expect(writeCountAs(LEITOR, inserir(C_A))).toBe(0);
  });
});

describe("0277 · LIGADO: quem escreve atividade e vínculo do negócio", () => {
  beforeAll(() => ligar(true));

  const atividade = (lead: string, tag: string) =>
    `insert into public.crm_lead_activities (organization_id, lead_id, source_module, type) values ('${ORG}', '${lead}', 'p1d', '${tag}')`;
  const vinculo = (lead: string) =>
    `insert into public.crm_lead_links (organization_id, lead_id, target_kind, target_id, link_kind) values ('${ORG}', '${lead}', 'contact', gen_random_uuid(), 'p1d')`;

  it("atividade: agent+ só em negócio que vê; leitor nunca; admin em qualquer", () => {
    expect(writeCountAs(AG_A, atividade(L_A, "p1d_on_a"))).toBe(1);
    expect(writeCountAs(AG_A, atividade(L_B, "p1d_on_b"))).toBe(0);
    expect(writeCountAs(GER_A, atividade(L_A, "p1d_on_ga"))).toBe(1);
    expect(writeCountAs(GER_A, atividade(L_B, "p1d_on_gb"))).toBe(0);
    expect(writeCountAs(LEITOR, atividade(L_A, "p1d_on_leitor"))).toBe(0);
    expect(writeCountAs(ADMIN, atividade(L_B, "p1d_on_admin"))).toBe(1);
  });

  it("vínculo: o mesmo para inserir; editar e apagar só do negócio que vê", () => {
    expect(writeCountAs(AG_A, vinculo(L_A))).toBe(1);
    expect(writeCountAs(AG_A, vinculo(L_B))).toBe(0);
    expect(writeCountAs(LEITOR, vinculo(L_A))).toBe(0);
    sql(`insert into public.crm_lead_links (organization_id, lead_id, target_kind, target_id, link_kind) values ('${ORG}', '${L_B}', 'contact', gen_random_uuid(), 'p1d-b')`);
    expect(writeCountAs(AG_A, `update public.crm_lead_links set link_kind = 'x' where organization_id = '${ORG}' and lead_id = '${L_B}'`)).toBe(0);
    expect(writeCountAs(AG_A, `delete from public.crm_lead_links where organization_id = '${ORG}' and lead_id = '${L_B}'`)).toBe(0);
    expect(writeCountAs(LEITOR, `delete from public.crm_lead_links where organization_id = '${ORG}' and lead_id = '${L_A}'`)).toBe(0);
    expect(writeCountAs(AG_B, `delete from public.crm_lead_links where organization_id = '${ORG}' and lead_id = '${L_B}'`)).toBe(1);
  });
});
