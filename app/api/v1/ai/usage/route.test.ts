/**
 * `GET /ai/usage` — a PROPRIEDADE que o classifica na varredura de visibilidade (#67, T3.5, `papel-minimo`).
 *
 * A rota lê `event_log` com client ADMIN (só do servidor), mas só para contar handoffs por dia (`select("created_at")`, agregado,
 * sem conteúdo), e só depois de `requireRole("manager")`. O que este teste mede, pelo comportamento: o `agent` toma 403 e
 * NENHUM client admin é criado; o `manager` chega à leitura.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "22222222-2222-4222-8222-222222222222";
const ORDEM = ["viewer", "agent", "manager", "admin"];
let papel = "agent";
const minimosPedidos: string[] = [];
let adminCriado = 0;

// O CLIENTE é um objeto comum (um `await` sobre ele devolve ele mesmo); só a CADEIA é thenable e resolve vazia.
const clienteFalso = (): unknown => {
  const cadeia: unknown = new Proxy(() => undefined, {
    get: (_t, k) => (k === "then" ? (ok: (v: unknown) => unknown) => ok({ count: 0, data: [], error: null }) : () => cadeia),
  });
  return { from: () => cadeia, rpc: () => cadeia };
};

vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async (minimo: string) => {
    minimosPedidos.push(minimo);
    return ORDEM.indexOf(papel) >= ORDEM.indexOf(minimo)
      ? { ok: true, user: { id: "u", idioma: "pt-BR" }, org: { orgId: ORG, role: papel } }
      : { ok: false, response: new Response(null, { status: 403 }) };
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => clienteFalso() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    adminCriado += 1;
    return clienteFalso();
  },
}));

import { GET } from "./route";

const chamar = () => GET(new NextRequest("http://localhost/api/v1/ai/usage"));

beforeEach(() => {
  papel = "agent";
  minimosPedidos.length = 0;
  adminCriado = 0;
});

describe("ai/usage — só manager+ chega à leitura com client admin", () => {
  it.each(["viewer", "agent"])("%s: 403 e o client admin NEM É CRIADO", async (p) => {
    papel = p;
    const res = await chamar();

    expect(res.status).toBe(403);
    expect(adminCriado).toBe(0);
  });

  it.each(["manager", "admin"])("%s: passa e lê event_log com o client admin", async (p) => {
    papel = p;
    const res = await chamar();

    expect(res.status).toBe(200);
    expect(adminCriado).toBe(1);
  });

  it("o papel mínimo que a rota PEDE é `manager` (é o que a classificação declara)", async () => {
    papel = "admin";
    await chamar();

    expect(minimosPedidos).toEqual(["manager"]);
  });
});
