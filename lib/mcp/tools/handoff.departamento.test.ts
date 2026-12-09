/**
 * O repasse da IA para uma pessoa segue o departamento da CONVERSA (spec 68, PRD-02, RF-04, CA-07).
 *
 * A seleção (`loadEligibleAttendants`) é simulada: ela tem os seus próprios testes. O que se prova aqui é o que o
 * repasse FAZ com ela — passa o departamento da conversa, só atribui a quem a seleção devolveu, e sem ninguém a
 * conversa entra na fila.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AtorDeVisibilidade } from "@/lib/visibilidade/regra";

const ORG = "22222222-2222-4222-8222-222222222222";
const SETOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CONV = "c0000000-0000-4000-8000-00000000000a";
const CANAL = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ANA = "11111111-1111-4111-8111-11111111111a";
const BIA = "11111111-1111-4111-8111-11111111111b";

const triggerHandoff = vi.fn(async () => ({ triggered: true }));
const escopos: unknown[] = [];
let elegiveis: Array<{ userId: string; scheduleSnapshot: unknown }> = [];
const rpcs: Array<{ fn: string; args: Record<string, unknown> }> = [];

vi.mock("@/lib/ai/handoff/orchestrator", () => ({ triggerHandoff: (...a: unknown[]) => triggerHandoff(...(a as [])) }));
vi.mock("@/lib/atendimento/origem", () => ({
  beginServiceAtOrigin: async () => undefined,
  assertServiceBoundarySupabase: async () => undefined,
}));
vi.mock("@/lib/routing/eligibles", () => ({
  loadEligibleAttendants: async (_c: unknown, _o: string, _n: Date, escopo: unknown) => {
    escopos.push(escopo);
    return elegiveis;
  },
}));
vi.mock("@/lib/routing/decide", () => ({ selectRoundRobin: (e: Array<{ userId: string }>) => e[0]?.userId ?? null }));
vi.mock("@/lib/routing/queue", () => ({ getQueuePosition: async () => 3 }));

const LINHA = {
  id: CONV, organization_id: ORG, contact_id: null, channel_session_id: CANAL, last_inbound_at: null,
  assigned_to_user_id: null, department_id: SETOR_A,
};

function supabaseFalso() {
  return {
    rpc(fn: string, args: Record<string, unknown>) {
      rpcs.push({ fn, args });
      return Promise.resolve({ data: fn === "fn_channel_routing_claim" ? "assigned" : null, error: null });
    },
    from(tabela: string) {
      if (tabela === "organizations") {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { settings: {} }, error: null }) }) }) };
      }
      if (tabela === "conversations") {
        const cadeia: Record<string, unknown> = {
          select: () => cadeia,
          update: () => cadeia,
          eq: () => cadeia,
          is: () => cadeia,
          in: () => cadeia,
          maybeSingle: async () => ({ data: LINHA, error: null }),
          then: (res: (v: unknown) => unknown) => Promise.resolve({ data: [{ id: CONV }], error: null }).then(res),
        };
        return cadeia;
      }
      return { select: () => ({ eq: () => ({ eq: () => ({ order: () => ({ limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) }) }) };
    },
  };
}

const nativo: AtorDeVisibilidade = { tipo: "sistema", motivo: "runtime nativo em processo" };
const ctx = () =>
  ({
    organizationId: ORG, role: "agent", actor: { type: "ai_agent", id: "run-1", agent_id: "agent-1" },
    requestId: "44444444-4444-4444-8444-444444444444", visibilidade: nativo, supabase: supabaseFalso(),
  }) as never;
const entrada = (extra: Record<string, unknown> = {}) => ({
  conversation_id: CONV, reason: "requested_human", urgency: "normal" as const, ...extra,
});

beforeEach(() => {
  escopos.length = 0;
  rpcs.length = 0;
  elegiveis = [];
  triggerHandoff.mockClear();
});

describe("crm_request_human_handoff e o departamento da conversa", () => {
  it("CA-07: passa o departamento da CONVERSA à seleção", async () => {
    const { crmRequestHumanHandoff } = await import("./handoff");
    await crmRequestHumanHandoff.handler(entrada(), ctx());
    expect(escopos).toEqual([{ kind: "conversation_channel", channelSessionId: CANAL, departmentId: SETOR_A }]);
  });

  it("CA-07: destino pedido que a seleção não devolveu (fora do departamento) NÃO é atribuído", async () => {
    elegiveis = [{ userId: BIA, scheduleSnapshot: {} }]; // só a Bia é do departamento
    const { crmRequestHumanHandoff } = await import("./handoff");
    const r = (await crmRequestHumanHandoff.handler(entrada({ target_user_id: ANA }), ctx())) as { assigned_to: string | null };
    const claims = rpcs.filter((c) => c.fn === "fn_channel_routing_claim");
    expect(claims).toHaveLength(1);
    expect(claims[0]!.args.p_user).toBe(BIA);
    expect(rpcs.some((c) => c.args.p_user === ANA)).toBe(false);
    expect(r.assigned_to).toBe(BIA);
  });

  it("CA-07: destino pedido que é elegível no departamento é atribuído a ele", async () => {
    elegiveis = [{ userId: BIA, scheduleSnapshot: {} }, { userId: ANA, scheduleSnapshot: {} }];
    const { crmRequestHumanHandoff } = await import("./handoff");
    await crmRequestHumanHandoff.handler(entrada({ target_user_id: ANA }), ctx());
    expect(rpcs.find((c) => c.fn === "fn_channel_routing_claim")!.args.p_user).toBe(ANA);
  });

  it("CA-07: sem membro elegível no departamento, ninguém é atribuído e a conversa entra na fila", async () => {
    elegiveis = [];
    const { crmRequestHumanHandoff } = await import("./handoff");
    const r = (await crmRequestHumanHandoff.handler(entrada({ target_user_id: ANA }), ctx())) as {
      assigned_to: string | null; queued: boolean; position: number | null;
    };
    expect(rpcs.some((c) => c.fn === "fn_channel_routing_claim")).toBe(false);
    expect(rpcs.some((c) => c.fn === "fn_request_channel_routing")).toBe(true);
    expect(r).toMatchObject({ assigned_to: null, queued: true, position: 3 });
  });
});
