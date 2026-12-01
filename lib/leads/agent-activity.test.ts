/**
 * O funil do motor (`pg.Pool`): a linha leva a conversa, e a perda dela não é silenciosa (T3.3 da #67).
 *
 * O dublê não prova que o SQL roda; isso é `tests/invariants/emissores-gravam-a-conversa.test.ts`, em banco real.
 */
import type pg from "pg";
import { describe, expect, it } from "vitest";

import { emitAgentActivityForContact } from "./agent-activity";

const ORG = "org-1";
const CONTATO = "contato-1";
const CONVERSA = "conversa-1";
const LEAD = {
  id: "lead-1",
  organization_id: ORG,
  pipeline_id: "p",
  status: "open",
  last_activity_at: null,
  created_at: "2026-01-01T00:00:00Z",
};

function poolFake(opts: { erroNoInsert?: boolean; erroNoAviso?: boolean } = {}) {
  const chamadas: Array<{ sql: string; params: unknown[] }> = [];
  const pool = {
    async query(sql: string, params: unknown[] = []) {
      chamadas.push({ sql, params });
      if (/from crm_leads/i.test(sql)) return { rows: [LEAD] };
      if (/from crm_pipelines/i.test(sql)) return { rows: [{ id: "p" }] };
      if (/insert into crm_lead_activities/i.test(sql) && opts.erroNoInsert) throw new Error("coluna sumiu");
      if (/emit_event/i.test(sql) && opts.erroNoAviso) throw new Error("event_log caiu");
      return { rows: [] };
    },
  } as unknown as pg.Pool;
  return { pool, chamadas };
}

const emitir = (pool: pg.Pool) =>
  emitAgentActivityForContact({
    pool,
    organizationId: ORG,
    contactId: CONTATO,
    type: "handoff_triggered",
    conversationId: CONVERSA,
    sourceModule: "human-handoff",
    reason: "Atendimento passado para uma pessoa",
  });

describe("emitAgentActivityForContact · a conversa vai na linha", () => {
  it("o insert grava `conversation_id`, na posição da coluna", async () => {
    const f = poolFake();
    await emitir(f.pool);
    const insert = f.chamadas.find((c) => /insert into crm_lead_activities/i.test(c.sql))!;
    const colunas = insert.sql
      .slice(insert.sql.indexOf("(") + 1, insert.sql.indexOf(")"))
      .split(",")
      .map((s) => s.trim());
    expect(colunas).toContain("conversation_id");
    expect(insert.params[colunas.indexOf("conversation_id")]).toBe(CONVERSA);
    expect(insert.params).toHaveLength(colunas.length);
  });
});

describe("emitAgentActivityForContact · a falha do insert é contada (R-2, T6)", () => {
  it("grava `crm.activity_write_failed` e relança o erro original", async () => {
    const f = poolFake({ erroNoInsert: true });
    await expect(emitir(f.pool)).rejects.toThrow("coluna sumiu");
    const aviso = f.chamadas.find((c) => /emit_event/i.test(c.sql))!;
    expect(aviso.sql).toContain("crm.activity_write_failed");
    expect(aviso.params).toContain(LEAD.id);
    expect(aviso.params).toContain(ORG);
    expect(aviso.params.join(" ")).toContain("handoff_triggered");
    // O texto da atividade não vai para o aviso.
    expect(aviso.params.join(" ")).not.toContain("passado para uma pessoa");
  });

  it("se até o aviso falhar, o erro que sobe continua sendo o do insert", async () => {
    const f = poolFake({ erroNoInsert: true, erroNoAviso: true });
    await expect(emitir(f.pool)).rejects.toThrow("coluna sumiu");
  });
});
