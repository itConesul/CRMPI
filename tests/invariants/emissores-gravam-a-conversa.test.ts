import { execFileSync } from "node:child_process";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyScheduleFollowup } from "@/lib/agent-engine/agent/schedule-followup";
import { emitAgentActivityForContact } from "@/lib/leads/agent-activity";

/**
 * Os emissores do motor (`pg.Pool`) contra Postgres real (T3.3 da #67, PR do código).
 *
 * Os testes de unidade usam um pool de mentira: provam o que é ENVIADO, não que o banco aceita. Aqui se prova o efeito:
 *
 *  1. o `insert` do motor, com a coluna nova, roda e a linha lê a conversa;
 *  2. o retorno agendado pela IA sai com `source_id` nulo e `conversation_id` preenchido (CA-9);
 *  3. quando o banco RECUSA a linha (conversa de outra organização, FK composta), o motor conta a perda em `event_log`
 *     pelo `emit_event` de verdade, e o erro original sobe.
 */

const container = process.env.TEST_DB_CONTAINER;
if (!container) {
  throw new Error("TEST_DB_CONTAINER not set — rode via `pnpm test:db` (scripts/test-db.sh)");
}
const containerName: string = container;
const porta = process.env.TEST_DB_PORT ?? "54329";

function psql(script: string): string {
  return execFileSync(
    "docker",
    ["exec", "-i", containerName, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-tA", "-f", "-"],
    { input: script, encoding: "utf8" },
  ).trim();
}

const u = (n: number): string => `3a340000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ORG_A = u(1);
const ORG_B = u(2);
const PIPELINE = u(30);
const STAGE = u(31);
const LEAD = u(32);
const CONTATO_A = u(40);
const CONTATO_B = u(41);
const CANAL_A = u(20);
const CANAL_B = u(21);
const CONV_A = u(100);
const CONV_B = u(101);

let pool: pg.Pool;

beforeAll(() => {
  psql(`
    insert into organizations (id, slug, legal_name, display_name) values
      ('${ORG_A}', 'egc-a', 'EGC A', 'EGC A'), ('${ORG_B}', 'egc-b', 'EGC B', 'EGC B') on conflict do nothing;
    insert into contacts (id, organization_id, display_name) values
      ('${CONTATO_A}', '${ORG_A}', 'EGC A'), ('${CONTATO_B}', '${ORG_B}', 'EGC B') on conflict do nothing;
    insert into channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values
      ('${CANAL_A}', '${ORG_A}', 'egc-a', '\\x00'::bytea), ('${CANAL_B}', '${ORG_B}', 'egc-b', '\\x00'::bytea) on conflict do nothing;
    insert into conversations (id, organization_id, contact_id, channel_session_id, status) values
      ('${CONV_A}', '${ORG_A}', '${CONTATO_A}', '${CANAL_A}', 'open'),
      ('${CONV_B}', '${ORG_B}', '${CONTATO_B}', '${CANAL_B}', 'open') on conflict do nothing;
    insert into crm_pipelines (id, organization_id, name, slug) values ('${PIPELINE}', '${ORG_A}', 'EGC', 'egc') on conflict do nothing;
    insert into crm_stages (id, organization_id, pipeline_id, name, slug, position)
      values ('${STAGE}', '${ORG_A}', '${PIPELINE}', 'Novo', 'novo', 1000) on conflict do nothing;
    insert into crm_leads (id, organization_id, pipeline_id, stage_id, contact_id, title, status)
      values ('${LEAD}', '${ORG_A}', '${PIPELINE}', '${STAGE}', '${CONTATO_A}', 'Negócio EGC', 'open') on conflict do nothing;
    delete from cron_jobs where organization_id = '${ORG_A}';
    delete from crm_lead_activities where lead_id = '${LEAD}';
  `);
  pool = new pg.Pool({ connectionString: `postgres://postgres:postgres@127.0.0.1:${porta}/postgres`, max: 2 });
});

afterAll(async () => {
  await pool?.end();
});

const passagem = (conversationId: string) =>
  emitAgentActivityForContact({
    pool,
    organizationId: ORG_A,
    contactId: CONTATO_A,
    type: "handoff_triggered",
    conversationId,
    sourceModule: "human-handoff",
    sourceId: conversationId,
    reason: "Atendimento passado para uma pessoa",
    payload: { conversation_id: conversationId },
  });

const falhas = (): string =>
  psql(`select coalesce(string_agg(entity_id::text || '|' || (payload->>'activity_type'), ','), '')
          from event_log where organization_id = '${ORG_A}' and event_type = 'crm.activity_write_failed';`);

describe("o motor grava a conversa na linha do tempo", () => {
  it("a passagem para humano lê a conversa de volta", async () => {
    expect((await passagem(CONV_A)).routed).toBe(true);
    expect(
      psql(`select conversation_id from crm_lead_activities where lead_id = '${LEAD}' and type = 'handoff_triggered';`),
    ).toBe(CONV_A);
    expect(falhas()).toBe("");
  });

  it("o retorno agendado pela IA sai com source_id nulo e a conversa (CA-9)", async () => {
    const r = await applyScheduleFollowup(
      pool,
      {
        clock: () => new Date("2026-08-04T12:00:00Z"),
        knobs: { minAheadMs: 300_000, maxAheadMs: 15_552_000_000, staggerWindowMs: 0 },
      },
      { tenantId: ORG_A, leadId: CONTATO_A, conversationId: CONV_A },
      {
        reason: "reconfirmar",
        promised_at: "2026-08-06T13:00:00.000Z",
        promise: "confirmo na quarta",
        context_snapshot: null,
      },
    );
    expect(r.ok).toBe(true);
    expect(
      psql(`select coalesce(source_id::text, '(null)') || '|' || conversation_id
              from crm_lead_activities where lead_id = '${LEAD}' and type = 'followup_scheduled';`),
    ).toBe(`(null)|${CONV_A}`);
  });

  it("linha recusada pelo banco vira `crm.activity_write_failed`, e o erro sobe", async () => {
    await expect(passagem(CONV_B)).rejects.toThrow(/crm_lead_activities_conversation_fkey/);
    expect(falhas()).toBe(`${LEAD}|handoff_triggered`);
  });
});
