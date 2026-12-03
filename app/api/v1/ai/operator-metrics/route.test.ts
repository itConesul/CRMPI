/**
 * `GET /ai/operator-metrics` — a PROPRIEDADE que o classifica na varredura de visibilidade (#67, T3.5, `papel-minimo`).
 *
 * A rota lê `event_log` com client ADMIN (a tabela é só do servidor) e o payload guarda trecho de mensagem. Ela dispensa a
 * função de visibilidade porque ninguém abaixo de `manager` chega à leitura: o `requireRole("manager")` vem ANTES de o client
 * admin ser criado. O que este teste mede é isso, pelo comportamento: o `agent` toma 403 e o client admin NEM É CRIADO.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "22222222-2222-4222-8222-222222222222";
const ORDEM = ["viewer", "agent", "manager", "admin"];
let papel = "agent";
const minimosPedidos: string[] = [];
let adminCriado = 0;

vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async (minimo: string) => {
    minimosPedidos.push(minimo);
    return ORDEM.indexOf(papel) >= ORDEM.indexOf(minimo)
      ? { ok: true, user: { id: "u", idioma: "pt-BR" }, org: { orgId: ORG, role: papel } }
      : { ok: false, response: new Response(null, { status: 403 }) };
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    adminCriado += 1;
    // Qualquer método devolve a própria cadeia; aguardar resolve com contagem 0.
    const cadeia: unknown = new Proxy(() => undefined, {
      get: (_t, k) => (k === "then" ? (ok: (v: unknown) => unknown) => ok({ count: 0, data: null, error: null }) : () => cadeia),
    });
    return cadeia;
  },
}));

import { GET } from "./route";

beforeEach(() => {
  papel = "agent";
  minimosPedidos.length = 0;
  adminCriado = 0;
});

describe("ai/operator-metrics — só manager+ chega à leitura com client admin", () => {
  it.each(["viewer", "agent"])("%s: 403 e o client admin NEM É CRIADO", async (p) => {
    papel = p;
    const res = await GET();

    expect(res.status).toBe(403);
    expect(adminCriado).toBe(0);
  });

  it.each(["manager", "admin"])("%s: passa e lê com o client admin", async (p) => {
    papel = p;
    const res = await GET();

    expect(res.status).toBe(200);
    expect(adminCriado).toBe(1);
  });

  it("o papel mínimo que a rota PEDE é `manager` (é o que a classificação declara)", async () => {
    papel = "admin";
    await GET();

    expect(minimosPedidos).toEqual(["manager"]);
  });
});
