/**
 * `crm_request_human_handoff` respeita o alcance do token (#67, T3.6, T3): conversa de outro setor responde como
 * inexistente e NENHUM efeito do handoff acontece (silenciar o bot, atividade, evento, atribuição). As dependências do
 * handoff são simuladas; o que se prova é a ordem: a guarda vem antes de todas elas.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AtorDeVisibilidade } from "@/lib/visibilidade/regra";

const ORG = "22222222-2222-4222-8222-222222222222";
const SETOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SETOR_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CONV_A = "c0000000-0000-4000-8000-00000000000a";
const CONV_B = "c0000000-0000-4000-8000-00000000000b";

const triggerHandoff = vi.fn(async () => ({ triggered: false, reason: "idempotent_5s" }));
const beginServiceAtOrigin = vi.fn(async () => undefined);
vi.mock("@/lib/ai/handoff/orchestrator", () => ({ triggerHandoff: (...a: unknown[]) => triggerHandoff(...(a as [])) }));
vi.mock("@/lib/atendimento/origem", () => ({
  beginServiceAtOrigin: (...a: unknown[]) => beginServiceAtOrigin(...(a as [])),
  assertServiceBoundarySupabase: async () => undefined,
}));
vi.mock("@/lib/routing/eligibles", () => ({ loadEligibleAttendants: async () => [] }));
vi.mock("@/lib/routing/decide", () => ({ selectRoundRobin: () => null }));
vi.mock("@/lib/routing/queue", () => ({ getQueuePosition: async () => null }));

const LINHAS: Record<string, Record<string, unknown>> = {
  [CONV_A]: { id: CONV_A, organization_id: ORG, contact_id: null, channel_session_id: null, last_inbound_at: null, assigned_to_user_id: null, department_id: SETOR_A },
  [CONV_B]: { id: CONV_B, organization_id: ORG, contact_id: null, channel_session_id: null, last_inbound_at: null, assigned_to_user_id: null, department_id: SETOR_B },
};
let isolamentoLigado = true;
let falhaNaOrganizacao = false;
let colunasPedidas = "";

function supabaseFalso() {
  return {
    from(tabela: string) {
      if (tabela === "organizations") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () =>
                falhaNaOrganizacao
                  ? { data: null, error: { message: "detalhe interno do banco" } }
                  : { data: { settings: { department_isolation: { enabled: isolamentoLigado } } }, error: null },
            }),
          }),
        };
      }
      if (tabela === "conversations") {
        return {
          select: (colunas: string) => {
            colunasPedidas = colunas;
            return { eq: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: LINHAS[id] ?? null, error: null }) }) }) };
          },
        };
      }
      return { select: () => ({ eq: () => ({ eq: () => ({ order: () => ({ limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) }) }) };
    },
  };
}

const ctxCom = (visibilidade: AtorDeVisibilidade) =>
  ({
    organizationId: ORG,
    role: "agent",
    actor: { type: "ai_agent", id: "run-1", agent_id: "agent-1" },
    apiTokenId: "33333333-3333-4333-8333-333333333333",
    requestId: "44444444-4444-4444-8444-444444444444",
    visibilidade,
    supabase: supabaseFalso(),
  }) as never;

const restrito = (setores: string[]): AtorDeVisibilidade => ({ tipo: "token", tokenId: "t1", organizationId: ORG, alcance: { setores } });
const nativo: AtorDeVisibilidade = { tipo: "sistema", motivo: "runtime nativo em processo" };
const entrada = (id: string) => ({ conversation_id: id, reason: "requested_human", urgency: "normal" as const });

beforeEach(() => {
  triggerHandoff.mockClear();
  beginServiceAtOrigin.mockClear();
  isolamentoLigado = true;
  falhaNaOrganizacao = false;
  colunasPedidas = "";
});

describe("crm_request_human_handoff", () => {
  it("lê as colunas do alcance junto com a conversa (uma leitura só)", async () => {
    const { crmRequestHumanHandoff } = await import("./handoff");
    await crmRequestHumanHandoff.handler(entrada(CONV_A), ctxCom(restrito([SETOR_A])));
    expect(colunasPedidas).toContain("department_id");
    expect(colunasPedidas).toContain("assigned_to_user_id");
  });

  it("conversa do alcance: o handoff roda", async () => {
    const { crmRequestHumanHandoff } = await import("./handoff");
    await crmRequestHumanHandoff.handler(entrada(CONV_A), ctxCom(restrito([SETOR_A])));
    expect(triggerHandoff).toHaveBeenCalledTimes(1);
  });

  it("conversa de OUTRO setor: `conversation_not_found`, e NENHUM efeito do handoff acontece (RF-4, RF-5)", async () => {
    const { crmRequestHumanHandoff } = await import("./handoff");
    await expect(crmRequestHumanHandoff.handler(entrada(CONV_B), ctxCom(restrito([SETOR_A])))).rejects.toThrow(
      "conversation_not_found",
    );
    expect(triggerHandoff).not.toHaveBeenCalled();
    expect(beginServiceAtOrigin).not.toHaveBeenCalled();
  });

  it("o erro de fora do alcance é IDÊNTICO ao da conversa inexistente", async () => {
    const { crmRequestHumanHandoff } = await import("./handoff");
    const ctx = ctxCom(restrito([SETOR_A]));
    const fora = await crmRequestHumanHandoff.handler(entrada(CONV_B), ctx).catch((e) => (e as Error).message);
    const inexistente = await crmRequestHumanHandoff
      .handler(entrada("c0000000-0000-4000-8000-0000000000ff"), ctx)
      .catch((e) => (e as Error).message);
    expect(fora).toBe(inexistente);
  });

  it("isolamento desligado e runtime nativo: o handoff roda como hoje, em qualquer setor (RF-6, RF-7)", async () => {
    const { crmRequestHumanHandoff } = await import("./handoff");
    isolamentoLigado = false;
    await crmRequestHumanHandoff.handler(entrada(CONV_B), ctxCom(restrito([SETOR_A])));
    await crmRequestHumanHandoff.handler(entrada(CONV_B), ctxCom(nativo));
    expect(triggerHandoff).toHaveBeenCalledTimes(2);
  });

  it("FALHA FECHADA: organização ilegível recusa antes de qualquer leitura da conversa (RF-8)", async () => {
    const { crmRequestHumanHandoff } = await import("./handoff");
    falhaNaOrganizacao = true;
    await expect(crmRequestHumanHandoff.handler(entrada(CONV_A), ctxCom(restrito([SETOR_A])))).rejects.toThrow();
    expect(colunasPedidas).toBe("");
    expect(triggerHandoff).not.toHaveBeenCalled();
  });
});
