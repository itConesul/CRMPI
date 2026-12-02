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

describe("performHumanHandoff · o aviso `handoff` na Central (T3.3b)", () => {
  const rodar = async () => {
    let aviso: { sql: string; params: unknown[] } | null = null;
    const db = {
      async query(sql: string, params: unknown[] = []) {
        if (/insert into agent_inbox_items/i.test(sql)) aviso = { sql, params };
        if (/from crm_leads/i.test(sql)) return { rows: [LEAD] };
        return { rows: [] };
      },
    } as unknown as pg.Pool;
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await performHumanHandoff(db, IDS, { reason: "requested_human", conversationSummary: "resumo", log: log as any });
    return aviso as unknown as { sql: string; params: unknown[] };
  };

  it("grava a CONVERSA na coluna, mantendo `ref_kind='contact'` e o contato em `ref_id` (CA-9)", async () => {
    const { sql, params } = await rodar();
    expect(sql).toMatch(/\(organization_id, kind, severity, title, body, ref_kind, ref_id, conversation_id\)/);
    expect(sql).toMatch(/'handoff', 'critical', \$2, \$3, 'contact', \$4, \$5::uuid/);
    expect(params[3], "ref_id continua o contato").toBe(IDS.leadId);
    expect(params[4], "a conversa vai para a coluna nova").toBe(IDS.conversationId);
  });

  it("o dedupe CONTINUA pelo contato: olhar a conversa abriria um aviso por conversa do mesmo contato", async () => {
    const { sql } = await rodar();
    const where = sql.slice(sql.indexOf("where not exists"));
    expect(where).toMatch(/ref_kind = 'contact' and ref_id = \$4 and status = 'open'/);
    expect(where).not.toMatch(/conversation_id/);
  });
});
