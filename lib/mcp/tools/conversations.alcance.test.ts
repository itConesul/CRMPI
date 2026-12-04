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

function supabaseFalso() {
  return {
    from(tabela: string) {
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
