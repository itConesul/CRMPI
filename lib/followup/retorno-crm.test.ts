/**
 * CA-9 (T3.3 da #67), o lado do CRM: o retorno agendado por lead ou contato NÃO tem conversa e leva `source_id` = id do
 * lead. É por esse par que a T4b o separa do retorno da IA (`source_id` nulo, com conversa).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { agendaRetornoNoCrm } from "./retorno-crm";

const avisos = vi.hoisted(() => vi.fn());
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: avisos, error: vi.fn() } }));
vi.mock("@/lib/followup/retorno", async (importar) => ({
  ...(await importar<typeof import("@/lib/followup/retorno")>()),
  agendaRetorno: async () => ({
    ok: true,
    retorno: { id: "cron-1", quando: "2027-01-01T13:00:00Z", prometidoPara: "2027-01-01T13:00:00Z" },
  }),
}));

const ORG = "org-1";
const LEAD_ID = "lead-1";

function fake() {
  const inserts: Array<Record<string, unknown>> = [];
  const from = () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      insert: (row: Record<string, unknown>) => {
        inserts.push(row);
        return Promise.resolve({ error: null });
      },
      maybeSingle: () => Promise.resolve({ data: { id: LEAD_ID, contact_id: "contato-1" }, error: null }),
    };
    return chain;
  };
  return { admin: { from, rpc: async () => ({ error: null }) } as unknown as SupabaseClient, inserts };
}

describe("agendaRetornoNoCrm", () => {
  it("grava `followup_scheduled` com `source_id` = id do lead, sem conversa e sem aviso", async () => {
    const f = fake();
    const r = await agendaRetornoNoCrm(
      { admin: f.admin, orgId: ORG, actor: { type: "user", id: "u-1", role: "manager" } },
      { leadId: LEAD_ID },
      { motivo: "ligar de volta", prometidoPara: "2027-01-01T13:00:00Z", promessa: "ligar" },
    );
    expect(r.ok).toBe(true);
    expect(f.inserts).toHaveLength(1);
    expect(f.inserts[0]).toMatchObject({ type: "followup_scheduled", source_id: LEAD_ID, conversation_id: null });
    expect(avisos).not.toHaveBeenCalled();
  });
});
