/**
 * `POST /automation-rules/runs/[runId]/resend` — a PROPRIEDADE que a classifica na varredura de visibilidade (#67, T3.5,
 * `papel-minimo`).
 *
 * A rota lê `event_log` com `select("*")` e client ADMIN (o payload guarda trecho de mensagem). Dispensa a função de
 * visibilidade porque só `manager`+ chega lá: o `requireRole("manager")` vem antes de qualquer client admin. Medido pelo
 * comportamento: o `agent` toma 403 e NENHUM client admin é criado; o `manager` chega à leitura do `event_log`.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "22222222-2222-4222-8222-222222222222";
const ORDEM = ["viewer", "agent", "manager", "admin"];
let papel = "agent";
const minimosPedidos: string[] = [];
let adminCriado = 0;
const tabelasDoAdmin: string[] = [];

const DADOS: Record<string, unknown> = {
  automation_rule_runs: { id: "run-1", rule_id: "rule-1", event_id: "ev-1" },
  automation_rules: { id: "rule-1", name: "regra", actions: [] },
  event_log: { id: "ev-1", organization_id: ORG, event_type: "x", payload: {} },
};

// O CLIENTE é um objeto comum; só a CADEIA é thenable e resolve com o dado da tabela.
const clienteFalso = (aoLerTabela?: (t: string) => void): unknown => ({
  from: (tabela: string) => {
    aoLerTabela?.(tabela);
    const cadeia: unknown = new Proxy(() => undefined, {
      get: (_t, k) =>
        k === "then" ? (ok: (v: unknown) => unknown) => ok({ data: DADOS[tabela] ?? null, error: null }) : () => cadeia,
    });
    return cadeia;
  },
  rpc: () => Promise.resolve({ data: null, error: null }),
});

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
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => clienteFalso() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    adminCriado += 1;
    return clienteFalso((t) => tabelasDoAdmin.push(t));
  },
}));

import { POST } from "./route";

const chamar = () =>
  POST(new NextRequest("http://localhost/api/v1/automation-rules/runs/run-1/resend", { method: "POST" }), {
    params: Promise.resolve({ runId: "run-1" }),
  });

beforeEach(() => {
  papel = "agent";
  minimosPedidos.length = 0;
  adminCriado = 0;
  tabelasDoAdmin.length = 0;
});

describe("automation-rules/runs/[runId]/resend — só manager+ chega à leitura de event_log com client admin", () => {
  it.each(["viewer", "agent"])("%s: 403 e o client admin NEM É CRIADO", async (p) => {
    papel = p;
    const res = await chamar();

    expect(res.status).toBe(403);
    expect(adminCriado).toBe(0);
  });

  it.each(["manager", "admin"])("%s: passa e lê event_log com o client admin", async (p) => {
    papel = p;
    await chamar();

    expect(adminCriado).toBeGreaterThanOrEqual(1);
    expect(tabelasDoAdmin[0]).toBe("event_log");
  });

  it("o papel mínimo que a rota PEDE é `manager` (é o que a classificação declara)", async () => {
    papel = "admin";
    await chamar();

    expect(minimosPedidos).toEqual(["manager"]);
  });
});
