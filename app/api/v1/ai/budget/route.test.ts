/**
 * `GET`/`PATCH /ai/budget` — a PROPRIEDADE que classifica a rota na varredura de visibilidade (#67, T3.5, `papel-minimo`).
 *
 * A única leitura que a varredura acusa é a do PATCH (`retratarAvisos`: `agent_inbox_items` por client admin). O `GET` é
 * `manager` e não cria client admin. O PATCH exige `admin`: abaixo disso (inclusive `manager`) toma 403 e o client admin NEM É
 * CRIADO. Medido pelo comportamento, não pela presença de um símbolo.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as CheckBudget from "@/lib/ai/budget/check";

const ORG = "22222222-2222-4222-8222-222222222222";
const ORDEM = ["viewer", "agent", "manager", "admin"];
let papel = "agent";
const minimosPedidos: string[] = [];
let adminCriado = 0;
const getBudgetStatus = vi.fn(async () => ({ monthly_limit_cents: 0 }));

vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async (minimo: string) => {
    minimosPedidos.push(minimo);
    return ORDEM.indexOf(papel) >= ORDEM.indexOf(minimo)
      ? { ok: true, user: { id: "u", idioma: "pt-BR" }, org: { orgId: ORG, role: papel } }
      : { ok: false, response: new Response(null, { status: 403 }) };
  }),
}));
vi.mock("@/lib/ai/budget/check", async (importOriginal) => ({
  ...(await importOriginal<typeof CheckBudget>()),
  getBudgetStatus: (...a: unknown[]) => getBudgetStatus(...(a as [])),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    adminCriado += 1;
    // O CLIENTE é um objeto comum; só a CADEIA é thenable e resolve vazia.
    const cadeia: unknown = new Proxy(() => undefined, {
      get: (_t, k) => (k === "then" ? (ok: (v: unknown) => unknown) => ok({ data: null, error: null }) : () => cadeia),
    });
    return { from: () => cadeia, rpc: () => cadeia };
  },
}));

import { GET, PATCH } from "./route";

const patch = () =>
  PATCH(
    new NextRequest("http://localhost/api/v1/ai/budget", {
      method: "PATCH",
      body: JSON.stringify({ monthly_limit_cents: 10000 }),
    }),
  );
const get = () => GET(new NextRequest("http://localhost/api/v1/ai/budget"));

beforeEach(() => {
  papel = "agent";
  minimosPedidos.length = 0;
  adminCriado = 0;
  getBudgetStatus.mockClear();
});

describe("ai/budget PATCH — só admin chega à escrita com client admin", () => {
  it.each(["viewer", "agent", "manager"])("%s: 403 e o client admin NEM É CRIADO", async (p) => {
    papel = p;
    const res = await patch();

    expect(res.status).toBe(403);
    expect(adminCriado).toBe(0);
  });

  it("admin: passa e cria o client admin", async () => {
    papel = "admin";
    await patch();

    expect(adminCriado).toBeGreaterThanOrEqual(1);
    expect(minimosPedidos).toEqual(["admin"]);
  });
});

describe("ai/budget GET — manager+, e nunca cria client admin", () => {
  it.each(["viewer", "agent"])("%s: 403 e nem lê o status", async (p) => {
    papel = p;
    const res = await get();

    expect(res.status).toBe(403);
    expect(getBudgetStatus).not.toHaveBeenCalled();
  });

  it("manager: passa, lê o status e NÃO cria client admin", async () => {
    papel = "manager";
    const res = await get();

    expect(res.status).toBe(200);
    expect(getBudgetStatus).toHaveBeenCalledTimes(1);
    expect(adminCriado).toBe(0);
    expect(minimosPedidos).toEqual(["manager"]);
  });
});
