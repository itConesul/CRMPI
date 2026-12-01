/** Assumir, transferir, liberar e pausar a IA gravam a conversa, e a perda da linha é contada (T3.3 da #67). */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { registrarTrocaDeComando, type AtividadeDeComando } from "./atividade-de-comando";

vi.mock("@/lib/audit", () => ({ isServiceRoleConfigured: () => false }));

const ORG = "org-1";
const CONVERSA = "conversa-1";
const LEAD = {
  id: "lead-1",
  organization_id: ORG,
  pipeline_id: "p",
  status: "open",
  last_activity_at: null,
  created_at: "2026-01-01T00:00:00Z",
};

function fake(erroNoInsert?: string) {
  const inserts: Array<Record<string, unknown>> = [];
  const rpc: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const from = (tabela: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      limit: () => chain,
      insert: (row: Record<string, unknown>) => {
        inserts.push(row);
        return Promise.resolve({ error: erroNoInsert ? { message: erroNoInsert } : null });
      },
      maybeSingle: () => Promise.resolve({ data: { id: "p" }, error: null }),
      then: (r: (v: unknown) => unknown) =>
        Promise.resolve({ data: tabela === "crm_leads" ? [LEAD] : [], error: null }).then(r),
    };
    return chain;
  };
  const supabase = {
    from,
    rpc: (fn: string, args: Record<string, unknown>) => {
      rpc.push({ fn, args });
      return Promise.resolve({ data: null, error: null });
    },
  } as unknown as SupabaseClient;
  return { supabase, inserts, rpc };
}

const trocar = (supabase: SupabaseClient, tipo: AtividadeDeComando) =>
  registrarTrocaDeComando({
    supabase,
    organizationId: ORG,
    conversationId: CONVERSA,
    contactId: "contato-1",
    tipo,
    actor: { type: "user", id: "u-1", role: "agent" },
    motivo: "assumiu o atendimento",
  });

describe("registrarTrocaDeComando", () => {
  it.each([
    "conversation_claimed",
    "conversation_transferred",
    "conversation_released",
    "conversation_ai_paused",
  ] as const)("%s grava a conversa", async (tipo) => {
    const f = fake();
    await trocar(f.supabase, tipo);
    expect(f.inserts).toHaveLength(1);
    expect(f.inserts[0]).toMatchObject({ type: tipo, conversation_id: CONVERSA, source_id: CONVERSA });
    expect(f.rpc).toHaveLength(0);
  });

  it("insert recusado: grava `crm.activity_write_failed`", async () => {
    const f = fake("recusado");
    await trocar(f.supabase, "conversation_claimed");
    expect(f.rpc).toEqual([
      expect.objectContaining({
        fn: "emit_event",
        args: expect.objectContaining({
          p_event_type: "crm.activity_write_failed",
          p_entity_id: LEAD.id,
          p_organization_id: ORG,
        }),
      }),
    ]);
  });
});
