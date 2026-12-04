/**
 * `crm_send_whatsapp_message` respeita o alcance do token (#67, T3.6, T3): conversa de outro setor responde como
 * inexistente e NADA é enviado, gravado ou lido do cache de idempotência. O handler de envio é simulado.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AtorDeVisibilidade } from "@/lib/visibilidade/regra";

const ORG = "22222222-2222-4222-8222-222222222222";
const SETOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SETOR_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CONV_A = "c0000000-0000-4000-8000-00000000000a";
const CONV_B = "c0000000-0000-4000-8000-00000000000b";

const sendMessageHandler = vi.fn();
vi.mock("@/app/api/v1/messages/_handler", () => ({ sendMessageHandler: (...a: unknown[]) => sendMessageHandler(...a) }));

const CONVERSAS: Record<string, { id: string; assigned_to_user_id: string | null; department_id: string | null }> = {
  [CONV_A]: { id: CONV_A, assigned_to_user_id: null, department_id: SETOR_A },
  [CONV_B]: { id: CONV_B, assigned_to_user_id: null, department_id: SETOR_B },
};
let tabelasTocadas: string[] = [];
let isolamentoLigado = true;
let falhaNaOrganizacao = false;

function supabaseFalso() {
  return {
    from(tabela: string) {
      tabelasTocadas.push(tabela);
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
          select: () => ({
            eq: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: CONVERSAS[id] ?? null, error: null }) }) }),
          }),
        };
      }
      if (tabela === "idempotency_keys") {
        return {
          select: () => ({
            eq: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { response_body: { message_id: "m-cache" } }, error: null }) }) }) }),
          }),
          insert: () => Promise.resolve({ error: null }),
        };
      }
      throw new Error(`tabela inesperada: ${tabela}`);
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

beforeEach(() => {
  sendMessageHandler.mockReset();
  sendMessageHandler.mockResolvedValue({ id: "m1", status: "queued", external_id: null, sent_at: "2026-12-04T00:00:00Z" });
  tabelasTocadas = [];
  isolamentoLigado = true;
  falhaNaOrganizacao = false;
});

describe("crm_send_whatsapp_message", () => {
  it("conversa do alcance: envia", async () => {
    const { crmSendWhatsappMessage } = await import("./messages");
    const r = await crmSendWhatsappMessage.handler({ conversation_id: CONV_A, body: "oi", type: "text" }, ctxCom(restrito([SETOR_A])));
    expect(sendMessageHandler).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ message_id: "m1" });
  });

  it("conversa de OUTRO setor: 404 not_found e NADA é enviado (RF-4, RF-5)", async () => {
    const { crmSendWhatsappMessage } = await import("./messages");
    await expect(
      crmSendWhatsappMessage.handler({ conversation_id: CONV_B, body: "oi", type: "text" }, ctxCom(restrito([SETOR_A]))),
    ).rejects.toMatchObject({ status: 404, code: "not_found" });
    expect(sendMessageHandler).not.toHaveBeenCalled();
  });

  it("a guarda vem ANTES do cache de idempotência: uma chave repetida não devolve a resposta de conversa de outro setor", async () => {
    const { crmSendWhatsappMessage } = await import("./messages");
    await expect(
      crmSendWhatsappMessage.handler(
        { conversation_id: CONV_B, body: "oi", type: "text", idempotency_key: "run1:step1" },
        ctxCom(restrito([SETOR_A])),
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect(tabelasTocadas).not.toContain("idempotency_keys");
  });

  it("isolamento desligado e runtime nativo: envia como hoje, sem leitura extra da conversa", async () => {
    const { crmSendWhatsappMessage } = await import("./messages");
    isolamentoLigado = false;
    await crmSendWhatsappMessage.handler({ conversation_id: CONV_B, body: "oi", type: "text" }, ctxCom(restrito([SETOR_A])));
    tabelasTocadas = [];
    await crmSendWhatsappMessage.handler({ conversation_id: CONV_B, body: "oi", type: "text" }, ctxCom(nativo));
    expect(tabelasTocadas).toEqual([]);
    expect(sendMessageHandler).toHaveBeenCalledTimes(2);
  });

  it("FALHA FECHADA: organização ilegível recusa o envio (RF-8)", async () => {
    const { crmSendWhatsappMessage } = await import("./messages");
    falhaNaOrganizacao = true;
    await expect(
      crmSendWhatsappMessage.handler({ conversation_id: CONV_A, body: "oi", type: "text" }, ctxCom(restrito([SETOR_A]))),
    ).rejects.toThrow();
    expect(sendMessageHandler).not.toHaveBeenCalled();
  });
});
