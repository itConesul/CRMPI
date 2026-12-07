/**
 * Spec #71 (PRD-05), RF-06 e regra W-04 — o envio sem pessoa na tela, recusado pela janela, não é repetido, registra o
 * motivo e abre aviso na Central. O handler é dublado para recusar; o aviso é gravado pelo código de verdade.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/types";
import type { ActionCtx } from "@/lib/automation/types";

const sendMessageHandler = vi.fn();
const completeTurnForEnrollment = vi.fn(async (..._a: unknown[]) => {});

const CONVERSA = "conversa-1";
const FRONTEIRA = {
  organization_id: "org-1",
  contact_id: "contato-1",
  conversation_id: CONVERSA,
  service_revision: 1,
  demanda_id: null,
  demanda_revision: null,
};

vi.mock("@/app/api/v1/messages/_handler", () => ({
  sendMessageHandler: (...a: unknown[]) => sendMessageHandler(...a),
}));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/agenda/efeito", () => ({ assertAgendaEffectSupabase: async () => {} }));
vi.mock("@/lib/atendimento/origem-automacao", () => ({ serviceForAutomation: async () => FRONTEIRA }));
vi.mock("@/lib/atendimento/origem", () => ({ assertServiceBoundarySupabase: async () => {} }));
vi.mock("@/lib/automation/throttle", () => ({
  espacarEnvio: async () => {},
  checkDailyLimit: async () => ({ allowed: true }),
}));
vi.mock("@/lib/automation/dados-do-formulario", () => ({
  dadosDoFormularioDoContexto: async () => ({ dados: {}, origem: null, veioDeFormulario: false }),
}));
vi.mock("@/lib/agent-engine/agent/abordagem-de-formulario", () => ({
  gerarAbordagemDeFormulario: async () => ({ ok: true, texto: "Oi!" }),
}));
vi.mock("@/lib/agent-engine/db/request-pool", () => ({ getRequestPool: () => ({}) }));
vi.mock("@/lib/agent-engine/edge/llm/credentials", () => ({ llmEdgeConfigFromEnv: () => ({}) }));
vi.mock("@/lib/ai/elegibilidade/autorizacao", () => ({ autorizarContatoParaIA: async () => {} }));
vi.mock("@/lib/ai/elegibilidade/consulta-pre-go-live", () => ({
  decidirPreGoLiveDoCanalViaSupabase: async () => ({ permite: true }),
}));
vi.mock("@/lib/ai/elegibilidade/consulta-supabase", () => ({
  decidirElegibilidadeDaConversaViaSupabase: async () => null,
}));
vi.mock("@/lib/followup/turn-bridge", () => ({
  completeTurnForEnrollment: (...a: unknown[]) => completeTurnForEnrollment(...a),
}));
vi.mock("@/lib/followup/engine", () => ({ createSupabaseAdminClient: () => ({}) }));
vi.mock("@/lib/escalacao/atendentes", () => ({
  carregarRosterDeAtendimento: async () => [],
  podeAssumirAgora: () => false,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => {}) }));

import { getAction } from "@/lib/automation/actions";
import "@/lib/automation/actions/send-ai-message";
import "@/lib/automation/actions/send-whatsapp";
import { avisarLeadDoCrm } from "@/lib/ai/handoff/aviso-ao-lead";
import { sendFinalResponse } from "@/lib/ai/runtime/finalize";
import { enviarTextoFixoPendente } from "@/lib/followup/enviar-texto-fixo";

const recusa = () => new ApiError(422, "outside_messaging_window", undefined, "r1", "janela fechada");

let avisos: Record<string, unknown>[] = [];
let desfechosDoJob: string[] = [];

const JOB = {
  id: "job-1",
  organization_id: "org-1",
  contact_id: "contato-1",
  payload: { service_boundary: FRONTEIRA, fixed_body: "Oi", followup_enrollment_id: "enr-1", node_id: "no-1" },
};

/** Banco falso: o que interessa é o que entra na Central e como o job é encerrado. */
function banco() {
  const from = (tabela: string) => {
    let escrevendo: Record<string, unknown> | null = null;
    const q: Record<string, unknown> = new Proxy(
      {},
      {
        get(_a, metodo: string) {
          if (metodo === "then") {
            return (r: (v: unknown) => unknown) =>
              Promise.resolve({ data: tabela === "job_queue" && !escrevendo ? [JOB] : [], error: null }).then(r);
          }
          if (metodo === "maybeSingle" || metodo === "single") {
            return async () => {
              if (tabela === "job_queue") return { data: { id: "job-1", locked_by: "w", locked_at: "agora" }, error: null };
              if (tabela === "followup_enrollments") {
                return { data: { current_node_id: "no-1", status: "active", revision: 1 }, error: null };
              }
              if (tabela === "send_ledger") return { data: { id: "recibo-1" }, error: null };
              return { data: null, error: null };
            };
          }
          return (arg: unknown) => {
            if (metodo === "insert" && tabela === "agent_inbox_items") avisos.push(arg as Record<string, unknown>);
            if (metodo === "update" || metodo === "insert") escrevendo = arg as Record<string, unknown>;
            return q;
          };
        },
      },
    );
    return q;
  };
  const rpc = async (nome: string, args: Record<string, unknown>) => {
    if (nome === "fn_followup_inline_settle") desfechosDoJob.push(args.p_done ? "encerrado" : "volta_para_a_fila");
    return { data: true, error: null };
  };
  return { from, rpc } as never;
}

const avisoDaConversa = () =>
  expect.objectContaining({ kind: "message_send_stuck", conversation_id: CONVERSA, organization_id: "org-1" });

beforeEach(() => {
  avisos = [];
  desfechosDoJob = [];
  completeTurnForEnrollment.mockClear();
  sendMessageHandler.mockReset();
  sendMessageHandler.mockImplementation(async () => {
    throw recusa();
  });
});

describe("automação recusada pela janela", () => {
  it.each([
    ["send_whatsapp_message", { template: "Oi" }],
    ["send_ai_message", { agent_id: "agente", instruction: "Cumprimente." }],
  ])("CA-16: %s termina failed com o motivo e abre aviso com a conversa", async (tipo, config) => {
    const ctx: ActionCtx = {
      admin: banco(),
      organizationId: "org-1",
      ruleId: "regra-1",
      ruleName: "Boas-vindas",
      event: { id: "evento-1" } as ActionCtx["event"],
      requestId: "r1",
      context: { contact: { id: "contato-1", phone_number: "+5531999998888" } },
    };
    const r = await getAction(tipo)!.execute(ctx, { channel_session_id: "numero", ...config });
    expect(r.status).toBe("failed");
    expect(r.error).toMatch(/janela de 24h/i);
    expect(avisos).toEqual([avisoDaConversa()]);
  });
});

describe("follow-up de envio imediato recusado pela janela", () => {
  it("CA-17: encerra o job sem nova tentativa, registra o pulo e abre aviso", async () => {
    expect(await enviarTextoFixoPendente(banco())).toBe(0);
    expect(desfechosDoJob).toEqual(["encerrado"]);
    expect(completeTurnForEnrollment).toHaveBeenCalledWith(
      expect.anything(),
      "org-1",
      "enr-1",
      "no-1",
      { kind: "skipped", reason: "outside_messaging_window" },
      undefined,
      "job-1",
      expect.anything(),
    );
    expect(avisos).toEqual([avisoDaConversa()]);
  });

  it("CA-17: falha ao registrar o pulo não derruba a rodada, e o job volta para a fila", async () => {
    completeTurnForEnrollment.mockRejectedValueOnce(new Error("banco fora do ar"));
    await expect(enviarTextoFixoPendente(banco())).resolves.toBe(0);
    expect(desfechosDoJob).toEqual(["volta_para_a_fila"]);
  });
});

describe("envios do automático recusados pela janela", () => {
  it("CA-18: o aviso de passagem não lança, diz o motivo e abre aviso com a conversa", async () => {
    const r = await avisarLeadDoCrm(banco(), {
      organizationId: "org-1",
      conversationId: CONVERSA,
      contactId: "contato-1",
      reason: "requested_human",
    });
    expect(r).toEqual({ avisado: false, porque: "outside_messaging_window" });
    expect(avisos).toEqual([avisoDaConversa()]);
  });

  it("CA-19: a resposta final do runtime devolve nulo sem lançar e abre aviso", async () => {
    const r = await sendFinalResponse({
      supabase: banco(),
      organizationId: "org-1",
      conversationId: CONVERSA,
      agentId: "agente",
      runId: "run-1",
      text: "Segue a resposta",
      requestId: "r1",
    } as Parameters<typeof sendFinalResponse>[0]);
    expect(r).toBeNull();
    expect(avisos).toEqual([avisoDaConversa()]);
  });

  it("CA-19: outro erro de envio não vira aviso de janela", async () => {
    sendMessageHandler.mockImplementation(async () => {
      throw new Error("banco fora do ar");
    });
    await sendFinalResponse({
      supabase: banco(),
      organizationId: "org-1",
      conversationId: CONVERSA,
      agentId: "agente",
      runId: "run-1",
      text: "x",
      requestId: "r1",
    } as Parameters<typeof sendFinalResponse>[0]);
    expect(avisos).toEqual([]);
  });
});
