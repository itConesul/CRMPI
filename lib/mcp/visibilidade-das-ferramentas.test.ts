/**
 * O que as ferramentas do MCP usam para aplicar o alcance do token (#67, T3.6, T3): decidir sobre uma conversa, filtrar a
 * lista na consulta, e falhar FECHADO. Sem banco: um cliente falso que conta as leituras.
 */
import { beforeEach, describe, expect, it } from "vitest";

import type { AtorDeVisibilidade } from "@/lib/visibilidade/regra";

import { carregarVisao, conversaNoAlcance } from "./visibilidade-das-ferramentas";
import type { McpContext } from "./types";

const ORG = "22222222-2222-4222-8222-222222222222";
const SETOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SETOR_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CONVERSA_A = "c0000000-0000-4000-8000-00000000000a";
const CONVERSA_B = "c0000000-0000-4000-8000-00000000000b";
const CONVERSA_SEM_SETOR = "c0000000-0000-4000-8000-00000000000c";
const DONO = "11111111-1111-4111-8111-111111111111";

const CONVERSAS: Record<string, { id: string; assigned_to_user_id: string | null; department_id: string | null }> = {
  [CONVERSA_A]: { id: CONVERSA_A, assigned_to_user_id: null, department_id: SETOR_A },
  [CONVERSA_B]: { id: CONVERSA_B, assigned_to_user_id: DONO, department_id: SETOR_B },
  [CONVERSA_SEM_SETOR]: { id: CONVERSA_SEM_SETOR, assigned_to_user_id: null, department_id: null },
};

let leituras: string[] = [];
let isolamentoLigado = true;
let falhaNaOrganizacao = false;

function supabaseFalso() {
  return {
    from(tabela: string) {
      leituras.push(tabela);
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
            eq: () => ({
              eq: (_c: string, id: string) => ({
                maybeSingle: async () => ({ data: CONVERSAS[id] ?? null, error: null }),
              }),
            }),
          }),
        };
      }
      throw new Error(`tabela inesperada: ${tabela}`);
    },
  };
}

function ctxCom(visibilidade: AtorDeVisibilidade): McpContext {
  return {
    organizationId: ORG,
    role: "agent",
    actor: { type: "ai_agent", id: "run-1", agent_id: "agent-1" },
    apiTokenId: "33333333-3333-4333-8333-333333333333",
    requestId: "44444444-4444-4444-8444-444444444444",
    visibilidade,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    supabase: supabaseFalso() as any,
  } as McpContext;
}

const token = (setores: string[]): AtorDeVisibilidade => ({
  tipo: "token",
  tokenId: "t1",
  organizationId: ORG,
  alcance: { setores },
});

beforeEach(() => {
  leituras = [];
  isolamentoLigado = true;
  falhaNaOrganizacao = false;
});

describe("carregarVisao: quando nem consulta o banco", () => {
  it("o runtime nativo (`sistema`) vê tudo e NÃO lê nada: o caminho de hoje não ganha query nem ponto de falha (CA-6)", async () => {
    const visao = await carregarVisao(ctxCom({ tipo: "sistema", motivo: "runtime nativo em processo" }));
    expect(leituras).toEqual([]);
    expect(visao.regra).toEqual({ tipo: "tudo" });
    expect(visao.filtroDeConversas()).toBeNull();
    expect(visao.alcanca({ assigned_to_user_id: DONO, department_id: SETOR_B })).toBe(true);
  });

  it("token de empresa inteira vê tudo e também não lê nada", async () => {
    const visao = await carregarVisao(
      ctxCom({ tipo: "token", tokenId: "t1", organizationId: ORG, alcance: "organizacao" }),
    );
    expect(leituras).toEqual([]);
    expect(visao.filtroDeConversas()).toBeNull();
    expect(visao.alcanca({ assigned_to_user_id: null, department_id: SETOR_B })).toBe(true);
  });

  it("`sistema` sem motivo continua recusado (a isenção é declarada)", async () => {
    await expect(carregarVisao(ctxCom({ tipo: "sistema", motivo: "" }))).rejects.toThrow(/motivo/);
  });
});

describe("carregarVisao: token restrito", () => {
  it("isolamento DESLIGADO: vê tudo, como hoje (RF-6)", async () => {
    isolamentoLigado = false;
    const visao = await carregarVisao(ctxCom(token([SETOR_A])));
    expect(leituras).toEqual(["organizations"]);
    expect(visao.filtroDeConversas()).toBeNull();
    expect(visao.alcanca({ assigned_to_user_id: null, department_id: SETOR_B })).toBe(true);
  });

  it("isolamento LIGADO: só a conversa sem setor ou de um dos seus setores, de qualquer dono", async () => {
    const visao = await carregarVisao(ctxCom(token([SETOR_A])));
    expect(visao.alcanca({ assigned_to_user_id: null, department_id: null })).toBe(true);
    expect(visao.alcanca({ assigned_to_user_id: null, department_id: SETOR_A })).toBe(true);
    expect(visao.alcanca({ assigned_to_user_id: DONO, department_id: SETOR_A })).toBe(true);
    expect(visao.alcanca({ assigned_to_user_id: null, department_id: SETOR_B })).toBe(false);
    // O token não tem dono: ser "o dono" da conversa de outro setor não abre nada.
    expect(visao.alcanca({ assigned_to_user_id: DONO, department_id: SETOR_B })).toBe(false);
  });

  it("lista de setores VAZIA vê só a conversa sem setor, nunca a empresa inteira", async () => {
    const visao = await carregarVisao(ctxCom(token([])));
    expect(visao.alcanca({ assigned_to_user_id: null, department_id: null })).toBe(true);
    expect(visao.alcanca({ assigned_to_user_id: null, department_id: SETOR_A })).toBe(false);
    expect(visao.filtroDeConversas()).toBe("department_id.is.null");
  });

  it("o filtro da lista é o MESMO conjunto da decisão por linha (sem setor OU num dos setores)", async () => {
    const visao = await carregarVisao(ctxCom(token([SETOR_A, SETOR_B])));
    expect(visao.filtroDeConversas()).toBe(`department_id.is.null,department_id.in.(${SETOR_A},${SETOR_B})`);
  });

  it("FALHA FECHADA: se a organização não pôde ser lida, a chamada é recusada (RF-8), sem vazar o erro do banco para a regra", async () => {
    falhaNaOrganizacao = true;
    await expect(carregarVisao(ctxCom(token([SETOR_A])))).rejects.toThrow(/leitura do contexto da organização falhou/);
  });
});

describe("conversaNoAlcance: a guarda por id", () => {
  it("conversa do alcance é devolvida; fora do alcance e inexistente são a MESMA resposta (null, RF-5)", async () => {
    const ctx = ctxCom(token([SETOR_A]));
    expect(await conversaNoAlcance(ctx, CONVERSA_A)).toMatchObject({ department_id: SETOR_A });
    expect(await conversaNoAlcance(ctx, CONVERSA_SEM_SETOR)).toMatchObject({ department_id: null });
    expect(await conversaNoAlcance(ctx, CONVERSA_B)).toBeNull();
    expect(await conversaNoAlcance(ctx, "c0000000-0000-4000-8000-0000000000ff")).toBeNull();
  });

  it("com o isolamento desligado, a conversa de qualquer setor é alcançável", async () => {
    isolamentoLigado = false;
    expect(await conversaNoAlcance(ctxCom(token([SETOR_A])), CONVERSA_B)).not.toBeNull();
  });

  it("a falha de leitura da organização propaga: não vira 'inexistente' nem 'liberado'", async () => {
    falhaNaOrganizacao = true;
    await expect(conversaNoAlcance(ctxCom(token([SETOR_A])), CONVERSA_A)).rejects.toThrow();
  });
});
