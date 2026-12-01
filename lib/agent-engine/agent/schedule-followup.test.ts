import { describe, it, expect } from 'vitest';
import type pg from 'pg';

import { applyScheduleFollowup } from './schedule-followup';

/**
 * Pool fake: roteia por conteúdo da SQL. O guard anti-empilhamento faz um SELECT
 * (`enabled = true`); a criação faz o INSERT (`insert into cron_jobs`). Cada teste
 * decide o que o SELECT devolve — com ou sem pendente.
 */
function fakePool(pendentes: Array<{ id: string; promised_at: string | null }>): {
  db: pg.Pool;
  inserts: number;
} {
  let inserts = 0;
  const db = {
    async query(sql: string) {
      if (/insert into cron_jobs/i.test(sql)) {
        inserts += 1;
        return { rows: [{ id: 'cron-novo', next_run_at: new Date('2026-07-25T13:00:00Z') }] };
      }
      // guard SELECT
      return { rows: pendentes };
    },
  } as unknown as pg.Pool;
  return { db, get inserts() { return inserts; } } as { db: pg.Pool; inserts: number };
}

const CFG = {
  clock: () => new Date('2026-07-23T12:00:00Z'),
  knobs: { minAheadMs: 30 * 60_000, maxAheadMs: 30 * 86_400_000, staggerWindowMs: 60_000 },
};
const IDS = { tenantId: 'org-1', leadId: 'lead-1' };
const VALID = {
  reason: 'reconfirmar call',
  promised_at: '2026-07-25T13:00:00Z',
  promise: 'confirmar a call de diagnóstico',
  context_snapshot: null,
};

describe('applyScheduleFollowup — guard anti-empilhamento (1 pendente por lead)', () => {
  it('lead JÁ tem follow-up pendente → already_pending, NÃO cria segundo', async () => {
    const p = fakePool([{ id: 'cron-existente', promised_at: '2026-07-25T10:00:00Z' }]);
    const res = await applyScheduleFollowup(p.db, CFG, IDS, VALID);
    expect(res.ok).toBe(false);
    if (res.ok) throw new Error('esperava falha');
    expect(res.error.code).toBe('already_pending');
    expect(res.error.message).toContain('2026-07-25T10:00:00Z');
    expect(p.inserts).toBe(0); // o insert do cron NÃO rodou — sem empilhar
  });

  it('lead SEM pendente → agenda normalmente (cria 1)', async () => {
    const p = fakePool([]);
    const res = await applyScheduleFollowup(p.db, CFG, IDS, VALID);
    expect(res.ok).toBe(true);
    if (!res.ok) throw new Error('esperava sucesso');
    expect(res.cronJobId).toBe('cron-novo');
    expect(p.inserts).toBe(1);
  });

  it('o ensino manda usar data ABSOLUTA (anti "amanhã")', async () => {
    const p = fakePool([{ id: 'x', promised_at: null }]);
    const res = await applyScheduleFollowup(p.db, CFG, IDS, VALID);
    if (res.ok) throw new Error('esperava falha');
    expect(res.error.message.toLowerCase()).toContain('absoluta');
    expect(res.error.message).toContain('amanhã');
  });
});

describe('applyScheduleFollowup — a linha na timeline (CA-3 e CA-9 da T3.3, #67)', () => {
  it('caminho da IA: `source_id` NULO e `conversation_id` da conversa', async () => {
    let insert: { sql: string; params: unknown[] } | null = null;
    const db = {
      async query(sql: string, params: unknown[] = []) {
        if (/insert into crm_lead_activities/i.test(sql)) insert = { sql, params };
        if (/insert into cron_jobs/i.test(sql)) return { rows: [{ id: 'cron-novo', next_run_at: new Date('2026-07-25T13:00:00Z') }] };
        if (/from crm_leads/i.test(sql)) {
          return { rows: [{ id: 'lead-neg', organization_id: 'org-1', pipeline_id: 'p', status: 'open', last_activity_at: null, created_at: '2026-01-01T00:00:00Z' }] };
        }
        return { rows: [] };
      },
    } as unknown as pg.Pool;

    const res = await applyScheduleFollowup(db, CFG, { ...IDS, conversationId: 'conversa-1' }, VALID);
    expect(res.ok).toBe(true);

    const gravado = insert as unknown as { sql: string; params: unknown[] };
    const colunas = gravado.sql
      .slice(gravado.sql.indexOf('(') + 1, gravado.sql.indexOf(')'))
      .split(',')
      .map((s) => s.trim());
    expect(gravado.params[colunas.indexOf('type')]).toBe('followup_scheduled');
    expect(gravado.params[colunas.indexOf('source_id')]).toBeNull();
    expect(gravado.params[colunas.indexOf('conversation_id')]).toBe('conversa-1');
  });
});
