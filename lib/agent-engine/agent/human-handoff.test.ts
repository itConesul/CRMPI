/** A passagem para humano do motor (`pg.Pool`) grava a conversa na linha do tempo (T3.3 da #67). */
import type pg from "pg";
import { describe, expect, it, vi } from "vitest";

import { performHumanHandoff } from "./human-handoff";

const IDS = { tenantId: "org-1", leadId: "contato-1", conversationId: "conversa-1" };
const LEAD = {
  id: "lead-1",
  organization_id: IDS.tenantId,
  pipeline_id: "p",
  status: "open",
  last_activity_at: null,
  created_at: "2026-01-01T00:00:00Z",
};

describe("performHumanHandoff · a linha `handoff_triggered`", () => {
  it("leva a conversa na coluna, além do `source_id` e do payload", async () => {
    let insert: { sql: string; params: unknown[] } | null = null;
    const db = {
      async query(sql: string, params: unknown[] = []) {
        if (/insert into crm_lead_activities/i.test(sql)) insert = { sql, params };
        if (/from crm_leads/i.test(sql)) return { rows: [LEAD] };
        return { rows: [] };
      },
    } as unknown as pg.Pool;
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

    await performHumanHandoff(db, IDS, {
      reason: "requested_human",
      conversationSummary: "resumo",
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      log: log as any,
    });

    expect(log.warn).not.toHaveBeenCalled();
    const gravado = insert as unknown as { sql: string; params: unknown[] };
    const colunas = gravado.sql
      .slice(gravado.sql.indexOf("(") + 1, gravado.sql.indexOf(")"))
      .split(",")
      .map((s) => s.trim());
    expect(gravado.params[colunas.indexOf("type")]).toBe("handoff_triggered");
    expect(gravado.params[colunas.indexOf("conversation_id")]).toBe(IDS.conversationId);
    expect(gravado.params[colunas.indexOf("source_id")]).toBe(IDS.conversationId);
  });
});
