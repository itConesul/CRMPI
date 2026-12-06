import { beforeEach, describe, expect, it, vi } from "vitest";

const log = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: log }));

import { avisarEnvioQueFalhou } from "./desfecho-do-envio";

const ORG = "11111111-1111-4111-8111-111111111111";
const CONVERSA = "22222222-2222-4222-8222-222222222222";

/** O `supabase-js` de mentira: a busca de aviso repetido devolve "nenhum"; o insert é guardado. */
function adminFalso() {
  const inserts: Array<Record<string, unknown>> = [];
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "gte", "limit"]) chain[m] = () => chain;
  chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve);
  chain.insert = (row: Record<string, unknown>) => {
    inserts.push(row);
    return Promise.resolve({ error: null });
  };
  return { inserts, admin: { from: () => chain } as never };
}

beforeEach(() => {
  log.warn.mockClear();
  log.error.mockClear();
});

describe("avisarEnvioQueFalhou · o aviso `message_send_stuck` da automação (T3.3b)", () => {
  it("com conversa: grava `conversation_id` E mantém `ref_kind`/`ref_id` (o resolvedor de destino depende deles)", async () => {
    const { admin, inserts } = adminFalso();
    await avisarEnvioQueFalhou(admin, { organizationId: ORG, ruleName: "Boas-vindas", conversationId: CONVERSA, motivo: "WhatsApp fora do ar." });
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toMatchObject({
      organization_id: ORG,
      kind: "message_send_stuck",
      ref_kind: "conversation",
      ref_id: CONVERSA,
      conversation_id: CONVERSA,
    });
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("sem conversa: GRAVA o aviso com `conversation_id` nulo (o sinal é mais importante) e deixa rastro em log", async () => {
    const { admin, inserts } = adminFalso();
    await avisarEnvioQueFalhou(admin, { organizationId: ORG, ruleName: "Webhook", conversationId: null, motivo: "x" });
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toMatchObject({ conversation_id: null, ref_kind: null, ref_id: null });
    expect(log.warn).toHaveBeenCalledWith("inbox.aviso_sem_conversa", { kind: "message_send_stuck", organization_id: ORG });
  });
});
