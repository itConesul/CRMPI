/**
 * As ferramentas de LEITURA de conversa do MCP respeitam o alcance do token (#67, T3.6, T3): `crm_list_conversations`,
 * `crm_get_conversation` e `crm_get_conversation_history`. Os handlers compartilhados com o REST são simulados: o que se
 * prova aqui é o que a FERRAMENTA entrega a eles, e o que ela deixa de fazer quando a conversa está fora do alcance.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AtorDeVisibilidade } from "@/lib/visibilidade/regra";

const ORG = "22222222-2222-4222-8222-222222222222";
const SETOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SETOR_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const listConversationsHandler = vi.fn(async (..._args: unknown[]) => ({
  conversations: [] as Array<Record<string, unknown>>,
  cursor: null,
  has_more: false,
}));
const getConversationHandler = vi.fn();
const listMessagesHandler = vi.fn();

vi.mock("@/app/api/v1/conversations/_handler", () => ({
  listConversationsHandler: (...a: unknown[]) => listConversationsHandler(...a),
  getConversationHandler: (...a: unknown[]) => getConversationHandler(...a),
}));
vi.mock("@/app/api/v1/messages/_handler", () => ({ listMessagesHandler: (...a: unknown[]) => listMessagesHandler(...a) }));
vi.mock("@/lib/routing/queue", () => ({ getQueuePositions: async () => new Map() }));
vi.mock("./_users", () => ({ resolveUserNames: async () => new Map() }));

let isolamentoLigado = true;
let falhaNaOrganizacao = false;
let organizacoesLidas = 0;
let conversasLidas = 0;

const CONV_A = "c0000000-0000-4000-8000-00000000000a";
const CONV_B = "c0000000-0000-4000-8000-00000000000b";
const CONV_SEM_SETOR = "c0000000-0000-4000-8000-00000000000c";
const CONVERSAS: Record<string, { id: string; assigned_to_user_id: string | null; department_id: string | null }> = {
  [CONV_A]: { id: CONV_A, assigned_to_user_id: null, department_id: SETOR_A },
  [CONV_B]: { id: CONV_B, assigned_to_user_id: null, department_id: SETOR_B },
  [CONV_SEM_SETOR]: { id: CONV_SEM_SETOR, assigned_to_user_id: null, department_id: null },
};

function supabaseFalso() {
  return {
    from(tabela: string) {
      if (tabela === "conversations") {
        return {
          select: () => ({
            eq: () => ({
              eq: (_c: string, id: string) => ({
                maybeSingle: async () => {
                  conversasLidas += 1;
                  return { data: CONVERSAS[id] ?? null, error: null };
                },
              }),
            }),
          }),
        };
      }
      if (tabela !== "organizations") throw new Error(`tabela inesperada: ${tabela}`);
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => {
              organizacoesLidas += 1;
              return falhaNaOrganizacao
                ? { data: null, error: { message: "detalhe interno do banco" } }
                : { data: { settings: { department_isolation: { enabled: isolamentoLigado } } }, error: null };
            },
          }),
        }),
      };
    },
  };
}

function ctxCom(visibilidade: AtorDeVisibilidade) {
  return {
    organizationId: ORG,
    role: "agent",
    actor: { type: "ai_agent", id: "run-1", agent_id: "agent-1" },
    apiTokenId: "33333333-3333-4333-8333-333333333333",
    requestId: "44444444-4444-4444-8444-444444444444",
    visibilidade,
    supabase: supabaseFalso(),
  } as never;
}

const restrito = (setores: string[]): AtorDeVisibilidade => ({ tipo: "token", tokenId: "t1", organizationId: ORG, alcance: { setores } });
const empresaInteira: AtorDeVisibilidade = { tipo: "token", tokenId: "t1", organizationId: ORG, alcance: "organizacao" };
const nativo: AtorDeVisibilidade = { tipo: "sistema", motivo: "runtime nativo em processo" };

beforeEach(() => {
  listConversationsHandler.mockClear();
  getConversationHandler.mockReset();
  listMessagesHandler.mockReset();
  isolamentoLigado = true;
  falhaNaOrganizacao = false;
  organizacoesLidas = 0;
  conversasLidas = 0;
});

describe("crm_list_conversations", () => {
  it("token restrito: o filtro do alcance vai para a CONSULTA do handler (não depois da página)", async () => {
    const { crmListConversations } = await import("./conversations");
    await crmListConversations.handler({ limit: 10 }, ctxCom(restrito([SETOR_A])));
    const opcoes = listConversationsHandler.mock.calls[0]![3] as { filtroDeAlcance: string | null };
    expect(opcoes.filtroDeAlcance).toBe(`department_id.is.null,department_id.in.(${SETOR_A})`);
  });

  it("lista de setores vazia: o filtro é só `sem setor`, nunca ausente", async () => {
    const { crmListConversations } = await import("./conversations");
    await crmListConversations.handler({ limit: 10 }, ctxCom(restrito([])));
    expect((listConversationsHandler.mock.calls[0]![3] as { filtroDeAlcance: string | null }).filtroDeAlcance).toBe(
      "department_id.is.null",
    );
  });

  it("isolamento desligado, empresa inteira e runtime nativo: SEM filtro, e os dois últimos nem leem a organização (RF-6, RF-7, CA-6)", async () => {
    const { crmListConversations } = await import("./conversations");
    isolamentoLigado = false;
    await crmListConversations.handler({ limit: 10 }, ctxCom(restrito([SETOR_A])));
    expect((listConversationsHandler.mock.calls[0]![3] as { filtroDeAlcance: string | null }).filtroDeAlcance).toBeNull();

    organizacoesLidas = 0;
    for (const ator of [empresaInteira, nativo]) {
      await crmListConversations.handler({ limit: 10 }, ctxCom(ator));
      expect((listConversationsHandler.mock.calls.at(-1)![3] as { filtroDeAlcance: string | null }).filtroDeAlcance).toBeNull();
    }
    expect(organizacoesLidas).toBe(0);
  });

  it("FALHA FECHADA: se a organização não pôde ser lida, o handler nem é chamado (RF-8)", async () => {
    const { crmListConversations } = await import("./conversations");
    falhaNaOrganizacao = true;
    await expect(crmListConversations.handler({ limit: 10 }, ctxCom(restrito([SETOR_A])))).rejects.toThrow();
    expect(listConversationsHandler).not.toHaveBeenCalled();
  });
});

const detalhe = (id: string) => ({
  id,
  contact_id: null,
  channel_session_id: null,
  channel: "whatsapp",
  status: "open",
  assigned_to_user_id: null,
  assignee_kind: null,
  tags: [],
  is_group: false,
});

describe("crm_get_conversation", () => {
  it("conversa do setor do token: devolve o detalhe", async () => {
    const { crmGetConversation } = await import("./conversations");
    getConversationHandler.mockResolvedValue(detalhe(CONV_A));
    const r = (await crmGetConversation.handler({ conversation_id: CONV_A }, ctxCom(restrito([SETOR_A])))) as { id: string };
    expect(r.id).toBe(CONV_A);
  });

  it("conversa SEM setor: o token restrito a vê", async () => {
    const { crmGetConversation } = await import("./conversations");
    getConversationHandler.mockResolvedValue(detalhe(CONV_SEM_SETOR));
    await expect(crmGetConversation.handler({ conversation_id: CONV_SEM_SETOR }, ctxCom(restrito([SETOR_A])))).resolves.toBeDefined();
  });

  it("conversa de OUTRO setor responde como inexistente (404 not_found), e o handler nem é chamado (RF-5)", async () => {
    const { crmGetConversation } = await import("./conversations");
    await expect(crmGetConversation.handler({ conversation_id: CONV_B }, ctxCom(restrito([SETOR_A])))).rejects.toMatchObject({
      status: 404,
      code: "not_found",
    });
    expect(getConversationHandler).not.toHaveBeenCalled();
  });

  it("o erro de fora do alcance é IDÊNTICO ao da conversa que não existe: o token não descobre que ela existe", async () => {
    const { crmGetConversation } = await import("./conversations");
    const ctx = ctxCom(restrito([SETOR_A]));
    // `.catch((e) => e)` devolve `unknown`: o erro da ferramenta é um `ApiError`, e é o seu formato que se compara.
    type ErroDaFerramenta = { status: number; code: string; message: string };
    const fora = (await crmGetConversation.handler({ conversation_id: CONV_B }, ctx).catch((e) => e)) as ErroDaFerramenta;
    const inexistente = (await crmGetConversation
      .handler({ conversation_id: "c0000000-0000-4000-8000-0000000000ff" }, ctx)
      .catch((e) => e)) as ErroDaFerramenta;
    expect({ status: fora.status, code: fora.code, message: fora.message }).toEqual({
      status: inexistente.status,
      code: inexistente.code,
      message: inexistente.message,
    });
  });

  it("isolamento desligado, empresa inteira e runtime nativo: sem leitura extra, o handler responde como hoje (RF-6, RF-7)", async () => {
    const { crmGetConversation } = await import("./conversations");
    getConversationHandler.mockResolvedValue(detalhe(CONV_B));
    isolamentoLigado = false;
    await crmGetConversation.handler({ conversation_id: CONV_B }, ctxCom(restrito([SETOR_A])));
    for (const ator of [empresaInteira, nativo]) await crmGetConversation.handler({ conversation_id: CONV_B }, ctxCom(ator));
    expect(conversasLidas).toBe(0);
    expect(getConversationHandler).toHaveBeenCalledTimes(3);
  });

  it("FALHA FECHADA: organização ilegível recusa a chamada antes do handler (RF-8)", async () => {
    const { crmGetConversation } = await import("./conversations");
    falhaNaOrganizacao = true;
    await expect(crmGetConversation.handler({ conversation_id: CONV_A }, ctxCom(restrito([SETOR_A])))).rejects.toThrow();
    expect(getConversationHandler).not.toHaveBeenCalled();
  });
});

describe("crm_get_conversation_history", () => {
  const resultado = { messages: [], cursor: null, has_more: false };

  it("conversa do alcance: devolve o histórico", async () => {
    const { crmGetConversationHistory } = await import("./conversations");
    listMessagesHandler.mockResolvedValue(resultado);
    await expect(
      crmGetConversationHistory.handler({ conversation_id: CONV_A, limit: 20 }, ctxCom(restrito([SETOR_A]))),
    ).resolves.toMatchObject({ messages: [] });
  });

  it("conversa de outro setor: 404, e o handler NÃO roda — ele registra a visita do gestor (#70), que é um efeito", async () => {
    const { crmGetConversationHistory } = await import("./conversations");
    await expect(
      crmGetConversationHistory.handler({ conversation_id: CONV_B, limit: 20 }, ctxCom(restrito([SETOR_A]))),
    ).rejects.toMatchObject({ status: 404, code: "not_found" });
    expect(listMessagesHandler).not.toHaveBeenCalled();
  });

  it("empresa inteira e runtime nativo: sem leitura extra", async () => {
    const { crmGetConversationHistory } = await import("./conversations");
    listMessagesHandler.mockResolvedValue(resultado);
    for (const ator of [empresaInteira, nativo]) {
      await crmGetConversationHistory.handler({ conversation_id: CONV_B, limit: 20 }, ctxCom(ator));
    }
    expect(conversasLidas).toBe(0);
  });
});
