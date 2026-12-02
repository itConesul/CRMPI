import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * T3.3b (CA-3): o aviso `snooze_expired` que o cron abre ao reabrir a conversa grava a CONVERSA na coluna `conversation_id`,
 * além do `ref_kind`/`ref_id` que o resolvedor de destino usa.
 */
const estado = vi.hoisted(() => ({
  vencidas: [] as Array<Record<string, unknown>>,
  avisos: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/lib/env", () => ({ env: { INTERNAL_CRON_SECRET: "cron-secret", INTERNAL_SECRET: "internal-secret" } }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const chain: any = {};
      for (const m of ["select", "not", "lte", "eq", "update", "limit", "order"]) chain[m] = () => chain;
      // O "claim" atômico da conversa devolve a linha (este tick a processou).
      chain.maybeSingle = () => Promise.resolve({ data: { id: "claimed" }, error: null });
      // A varredura das vencidas é o `await` direto da cadeia.
      chain.then = (r: (v: unknown) => unknown) => Promise.resolve({ data: estado.vencidas, error: null }).then(r);
      chain.insert = (row: Record<string, unknown>) => {
        if (tabela === "agent_inbox_items") estado.avisos.push(row);
        return Promise.resolve({ error: null });
      };
      return chain;
    },
  }),
}));

const ORG = "11111111-1111-4111-8111-111111111111";
const CONVERSA = "22222222-2222-4222-8222-222222222222";

async function chamar(): Promise<Response> {
  const { POST } = await import("./route");
  return POST(
    new Request("http://test.local/api/v1/cron/snooze-watcher", {
      method: "POST",
      headers: { authorization: "Bearer cron-secret" },
    }) as never,
  );
}

beforeEach(() => {
  estado.vencidas = [];
  estado.avisos = [];
  vi.resetModules();
});

describe("snooze-watcher · o aviso `snooze_expired` (T3.3b)", () => {
  it("grava `conversation_id` E mantém `ref_kind='conversation'` e `ref_id`", async () => {
    estado.vencidas = [
      { id: CONVERSA, organization_id: ORG, snoozed_at: "2026-12-01T10:00:00Z", last_inbound_at: null, status: "open" },
    ];
    const res = await chamar();
    expect(res.status).toBe(200);
    expect(estado.avisos, "o aviso não foi inserido: o mock não exercita o caminho").toHaveLength(1);
    expect(estado.avisos[0]).toMatchObject({
      organization_id: ORG,
      kind: "snooze_expired",
      ref_kind: "conversation",
      ref_id: CONVERSA,
      conversation_id: CONVERSA,
    });
  });

  it("o lead que respondeu NÃO reabre e NÃO abre aviso (o teste acima não é vazio)", async () => {
    estado.vencidas = [
      { id: CONVERSA, organization_id: ORG, snoozed_at: "2026-12-01T10:00:00Z", last_inbound_at: "2026-12-01T11:00:00Z", status: "open" },
    ];
    await chamar();
    expect(estado.avisos).toHaveLength(0);
  });
});
