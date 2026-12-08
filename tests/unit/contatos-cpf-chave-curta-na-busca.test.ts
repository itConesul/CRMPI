import { describe, expect, it, vi } from "vitest";

import { listContactsHandler } from "@/app/api/v1/contacts/_handler";

/**
 * Revisão do #274 (integração com o #266): chave de CPF curta ou ausente na BUSCA por CPF inteiro, sem resultado, não pode
 * virar 500. Não há hash para perguntar se o contato existe fora do alcance: a lista vem vazia, como antes do D7.
 */
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/env", () => ({ env: { CPF_ENCRYPTION_KEY: "curta" } }));
vi.mock("@/lib/automation/start-conversation", () => ({ ensureConversation: vi.fn(), sessaoProntaParaEnvio: vi.fn(async () => null) }));

const ctx = { organization_id: "11111111-1111-4111-8111-111111111111", requestId: "r", actor: { type: "user", id: "u", role: "manager" } } as never;

describe("busca por CPF com a chave curta", () => {
  it("lista vazia, sem 500 e sem perguntar ao banco se o CPF existe", async () => {
    const rpc = vi.fn(async () => ({ data: true, error: null }));
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "is", "or", "order", "limit", "contains", "gt", "lt", "in"]) q[m] = () => q;
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
    const client = { from: () => q, rpc } as never;
    const r = await listContactsHandler(client, ctx, { search: "52998224725" } as never);
    expect(r.contacts).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });
});
