/**
 * Spec #71 (PRD-05), RF-05 — fora da janela de 24 h o SERVIDOR só deixa sair modelo, venha de quem vier.
 * `docs/specs/sdd/71-respostas-rapidas-e-janela/01-requisitos.md`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { sendMessageHandler } from "@/app/api/v1/messages/_handler";
import { PACING_DEFAULTS } from "@/lib/agent-engine/pacing/defaults";
import { BEFORE_SEND_GATES, messagingWindowGate, type GateContext } from "@/lib/agent-engine/guardrails/before-send";
import type { Actor, HandlerCtx } from "@/lib/api/handlers/types";
import type { SendMessageInput } from "@/lib/schemas";

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) } }),
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => {}) }));

const ORG = "11111111-1111-4111-8111-111111111111";
const CONV = "22222222-2222-4222-8222-222222222222";
const JA_SAIU = "99999999-9999-4999-8999-999999999999";

const haHoras = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

interface Cenario {
  canal?: "meta_cloud" | "zernio" | "waha";
  ultimaDoCliente: string | null;
  /** Mensagem já gravada com o identificador interno. */
  existente?: Record<string, unknown>;
  /** O insert colide com o identificador já usado (23505). */
  colide?: boolean;
}

function montar({ canal = "meta_cloud", ultimaDoCliente, existente, colide }: Cenario) {
  const inseridas: Record<string, unknown>[] = [];
  const conversa = {
    id: CONV,
    organization_id: ORG,
    contact_id: "contato",
    channel_session_id: "numero",
    is_group: false,
    group_chat_id: null,
    bot_silenced_until: null,
    provider_conversation_id: null,
    last_inbound_at: ultimaDoCliente,
    contacts: { phone_number: "+5531999998888", wa_identity: null, wa_lid: null, is_blocked: false },
    channel_sessions: {
      provider: canal,
      status: "WORKING",
      archived_at: null,
      waha_session_name: "default",
      meta_phone_number_id: "1",
      zernio_account_id: "conta",
    },
  };
  const cadeia = (resposta: () => unknown): Record<string, unknown> => {
    const q: Record<string, unknown> = new Proxy(
      {},
      {
        get(_a, metodo: string) {
          if (metodo === "then") return (r: (v: unknown) => unknown) => Promise.resolve(resposta()).then(r);
          if (metodo === "maybeSingle" || metodo === "single") return async () => resposta();
          return () => q;
        },
      },
    );
    return q;
  };
  const cliente = {
    from(tabela: string) {
      if (tabela === "conversations") return cadeia(() => ({ data: conversa, error: null }));
      if (tabela === "messages") {
        return {
          insert: (linha: Record<string, unknown>) => {
            if (colide) return cadeia(() => ({ data: null, error: { code: "23505", message: "duplicado" } }));
            inseridas.push(linha);
            return cadeia(() => ({ data: { id: "m1", ...linha }, error: null }));
          },
          update: (patch: Record<string, unknown>) =>
            cadeia(() => ({ data: { id: "m1", ...inseridas.at(-1), ...patch }, error: null })),
          select: () => cadeia(() => ({ data: existente ?? null, error: null })),
        };
      }
      return cadeia(() => ({ data: null, error: null }));
    },
    rpc: async () => ({ data: null, error: null }),
  } as unknown as SupabaseClient;
  return { cliente, inseridas };
}

const rede = vi.fn(async () => new Response(JSON.stringify({}), { status: 200 }));

beforeEach(() => {
  rede.mockClear();
  vi.stubGlobal("fetch", rede);
});

const PESSOA: Actor = { type: "user", id: "u1" };
const ATORES: Array<[string, Actor]> = [
  ["uma pessoa", PESSOA],
  ["um token de API", { type: "user", id: "t1", api_token_id: "t1" }],
  ["uma automação", { type: "webhook_source", id: "regra" }],
  ["a IA", { type: "ai_agent", id: "run", role: "manager" }],
];

const ctx = (actor: Actor, extra: Partial<HandlerCtx> = {}): HandlerCtx => ({
  organization_id: ORG,
  actor,
  requestId: "r1",
  ...extra,
});
const texto = (extra: Record<string, unknown> = {}) =>
  ({ conversation_id: CONV, type: "text", body: "oi", ...extra }) as SendMessageInput;

const FORA = { status: 422, code: "outside_messaging_window" };

describe("fora da janela, o servidor recusa o que não é modelo", () => {
  it.each(ATORES)("CA-11: texto de %s, 25 h depois, sem linha e sem chamada ao canal", async (_n, ator) => {
    const { cliente, inseridas } = montar({ ultimaDoCliente: haHoras(25) });
    await expect(sendMessageHandler(cliente, ctx(ator), texto())).rejects.toMatchObject(FORA);
    expect(inseridas).toEqual([]);
    expect(rede).not.toHaveBeenCalled();
  });

  it.each([
    ["mídia", { type: "image", media_url: "https://exemplo.com/a.jpg" }],
    ["contato", { type: "contact", metadata: { shared_contact: { name: "Ana", phone_number: "+5531988887777" } } }],
  ])("CA-11: %s também é recusado", async (_n, extra) => {
    const { cliente, inseridas } = montar({ ultimaDoCliente: haHoras(25) });
    await expect(sendMessageHandler(cliente, ctx(PESSOA), texto(extra))).rejects.toMatchObject(FORA);
    expect(inseridas).toEqual([]);
  });

  it("CA-11: vale no canal intermediado, e cliente que nunca escreveu não tem janela", async () => {
    for (const cenario of [{ canal: "zernio" as const, ultimaDoCliente: haHoras(25) }, { ultimaDoCliente: null }]) {
      const { cliente } = montar(cenario);
      await expect(sendMessageHandler(cliente, ctx(PESSOA), texto())).rejects.toMatchObject(FORA);
    }
  });
});

describe("o que TEM de continuar saindo", () => {
  it("CA-12: modelo é aceito fora da janela", async () => {
    const { cliente, inseridas } = montar({ ultimaDoCliente: haHoras(25) });
    await sendMessageHandler(
      cliente,
      ctx(PESSOA),
      texto({ type: "template", template_name: "retorno", template_language: "pt_BR" }),
    );
    expect(inseridas).toHaveLength(1);
  });

  it.each([
    ["dentro da janela", { ultimaDoCliente: haHoras(23) }],
    ["em canal sem janela, mesmo parado há dias", { canal: "waha" as const, ultimaDoCliente: haHoras(100) }],
    ["em canal sem janela, sem nenhuma mensagem do cliente", { canal: "waha" as const, ultimaDoCliente: null }],
  ])("CA-12: texto é aceito %s", async (_n, cenario) => {
    const { cliente, inseridas } = montar(cenario);
    await sendMessageHandler(cliente, ctx(PESSOA), texto());
    expect(inseridas).toHaveLength(1);
  });

  it("CA-12: envio que já saiu, reapresentado com a janela fechada, devolve a mensagem", async () => {
    const { cliente, inseridas } = montar({
      ultimaDoCliente: haHoras(25),
      existente: { id: JA_SAIU, status: "sent" },
    });
    const mensagem = await sendMessageHandler(
      cliente,
      ctx({ type: "webhook_source", id: "regra" }, { internalMessageId: JA_SAIU }),
      texto(),
    );
    expect(mensagem).toMatchObject({ id: JA_SAIU, status: "sent" });
    expect(inseridas).toEqual([]);
    expect(rede).not.toHaveBeenCalled();
  });

  it("CA-12: o que ficou na fila e não saiu continua recusado", async () => {
    const { cliente } = montar({ ultimaDoCliente: haHoras(25), existente: { id: JA_SAIU, status: "queued" } });
    await expect(
      sendMessageHandler(cliente, ctx(PESSOA, { internalMessageId: JA_SAIU }), texto()),
    ).rejects.toMatchObject(FORA);
  });

  it("CA-12: dentro da janela, a colisão de identificador continua devolvendo a mensagem já enviada", async () => {
    const { cliente } = montar({ ultimaDoCliente: haHoras(1), existente: { id: JA_SAIU, status: "sent" }, colide: true });
    const mensagem = await sendMessageHandler(cliente, ctx(PESSOA, { internalMessageId: JA_SAIU }), texto());
    expect(mensagem).toMatchObject({ id: JA_SAIU, status: "sent" });
    expect(rede).not.toHaveBeenCalled();
  });
});

describe("no motor do agente a trava é a rede da nova tentativa", () => {
  it("CA-20: o que o handler recusou, o before_send veta na tentativa seguinte, antes do canal", async () => {
    const ultimaDoCliente = haHoras(25);
    const { cliente } = montar({ ultimaDoCliente });
    await expect(
      sendMessageHandler(cliente, ctx({ type: "ai_agent", id: "run", role: "manager" }), texto()),
    ).rejects.toMatchObject(FORA);

    // A nova tentativa é um envio novo, e todo envio novo do motor passa pela cadeia antes do canal.
    expect(BEFORE_SEND_GATES).toContain(messagingWindowGate);
    const veredito = messagingWindowGate.evaluate({
      now: new Date(),
      provider: "meta_cloud",
      messagingWindow: { lastInboundAt: new Date(ultimaDoCliente) },
      pacing: { knobs: PACING_DEFAULTS },
    } as unknown as GateContext);
    expect(veredito).toMatchObject({ pass: false, code: "messaging_window_closed" });
    expect(rede).not.toHaveBeenCalled();
  });
});
