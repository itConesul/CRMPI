/**
 * As duas guardas do alcance sobre RETORNOS (#67, T3.6, T4): `retornoNoAlcance` (a conversa do `payload`) e
 * `atendimentoDoContatoNoAlcance` (a conversa que o atendimento escolheria). Sem banco: cliente falso por tabela.
 */
import { beforeEach, describe, expect, it } from "vitest";

import type { AtorDeVisibilidade } from "@/lib/visibilidade/regra";

import { atendimentoDoContatoNoAlcance, retornoNoAlcance } from "./alcance-dos-retornos";

const ORG = "22222222-2222-4222-8222-222222222222";
const SETOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SETOR_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CONV_A = "c0000000-0000-4000-8000-00000000000a";
const CONV_B = "c0000000-0000-4000-8000-00000000000b";
const CONV_SEM_SETOR = "c0000000-0000-4000-8000-00000000000c";

const RETORNOS: Record<string, { id: string; payload: Record<string, unknown> | null }> = {
  r_a: { id: "r_a", payload: { conversation_id: CONV_A } },
  r_b: { id: "r_b", payload: { conversation_id: CONV_B } },
  r_sem_setor: { id: "r_sem_setor", payload: { conversation_id: CONV_SEM_SETOR } },
  r_legado: { id: "r_legado", payload: { reason: "sem conversa" } },
  r_nulo: { id: "r_nulo", payload: null },
  r_vazio: { id: "r_vazio", payload: { conversation_id: "  " } },
  r_conversa_sumida: { id: "r_conversa_sumida", payload: { conversation_id: "c0000000-0000-4000-8000-0000000000ee" } },
};
const CONVERSAS: Record<string, { id: string; assigned_to_user_id: string | null; department_id: string | null }> = {
  [CONV_A]: { id: CONV_A, assigned_to_user_id: null, department_id: SETOR_A },
  [CONV_B]: { id: CONV_B, assigned_to_user_id: null, department_id: SETOR_B },
  [CONV_SEM_SETOR]: { id: CONV_SEM_SETOR, assigned_to_user_id: null, department_id: null },
};
let ultimaDoContato: (typeof CONVERSAS)[string] | null = null;
let isolamentoLigado = true;
let falhaNaOrganizacao = false;
let leituras: string[] = [];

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
      const q: Record<string, unknown> = {};
      let id = "";
      for (const m of ["select", "order", "limit", "eq"]) {
        q[m] = (...args: unknown[]) => {
          if (m === "eq" && args[0] === "id") id = String(args[1]);
          return q;
        };
      }
      q.maybeSingle = async () => {
        if (tabela === "cron_jobs") return { data: RETORNOS[id] ?? null, error: null };
        if (tabela === "conversations") return { data: id ? (CONVERSAS[id] ?? null) : ultimaDoContato, error: null };
        throw new Error(`tabela inesperada: ${tabela}`);
      };
      return q;
    },
  };
}

const ctxCom = (visibilidade: AtorDeVisibilidade) =>
  ({
    organizationId: ORG,
    role: "ai_operator",
    actor: { type: "ai_agent", id: "run-1", agent_id: "a1" },
    apiTokenId: "33333333-3333-4333-8333-333333333333",
    requestId: "44444444-4444-4444-8444-444444444444",
    visibilidade,
    supabase: supabaseFalso(),
  }) as never;

const restrito = (setores: string[]): AtorDeVisibilidade => ({ tipo: "token", tokenId: "t1", organizationId: ORG, alcance: { setores } });
const empresaInteira: AtorDeVisibilidade = { tipo: "token", tokenId: "t1", organizationId: ORG, alcance: "organizacao" };
const nativo: AtorDeVisibilidade = { tipo: "sistema", motivo: "runtime nativo em processo" };

beforeEach(() => {
  ultimaDoContato = null;
  isolamentoLigado = true;
  falhaNaOrganizacao = false;
  leituras = [];
});

describe("retornoNoAlcance", () => {
  it("retorno da conversa do setor do token, e o da conversa sem setor: do alcance", async () => {
    expect(await retornoNoAlcance(ctxCom(restrito([SETOR_A])), "r_a")).toBe(true);
    expect(await retornoNoAlcance(ctxCom(restrito([SETOR_A])), "r_sem_setor")).toBe(true);
  });

  it("retorno de conversa de OUTRO setor: fora do alcance", async () => {
    expect(await retornoNoAlcance(ctxCom(restrito([SETOR_A])), "r_b")).toBe(false);
  });

  it("retorno SEM conversa (legado, `payload` nulo ou `conversation_id` vazio) vale como sem setor (Q-5): do alcance", async () => {
    for (const id of ["r_legado", "r_nulo", "r_vazio"]) expect(await retornoNoAlcance(ctxCom(restrito([SETOR_A])), id), id).toBe(true);
  });

  it("retorno inexistente e retorno cuja conversa SUMIU: fora do alcance (\"não sei\" nunca vira \"pode ver\")", async () => {
    expect(await retornoNoAlcance(ctxCom(restrito([SETOR_A])), "nao_existe")).toBe(false);
    expect(await retornoNoAlcance(ctxCom(restrito([SETOR_A])), "r_conversa_sumida")).toBe(false);
  });

  it("isolamento desligado, empresa inteira e runtime nativo: tudo no alcance, SEM leitura do retorno", async () => {
    isolamentoLigado = false;
    expect(await retornoNoAlcance(ctxCom(restrito([SETOR_A])), "r_b")).toBe(true);
    leituras = [];
    for (const ator of [empresaInteira, nativo]) expect(await retornoNoAlcance(ctxCom(ator), "r_b")).toBe(true);
    expect(leituras).toEqual([]);
  });

  it("FALHA FECHADA: organização ilegível propaga (não vira 'do alcance' nem 'fora')", async () => {
    falhaNaOrganizacao = true;
    await expect(retornoNoAlcance(ctxCom(restrito([SETOR_A])), "r_a")).rejects.toThrow();
  });
});

describe("atendimentoDoContatoNoAlcance", () => {
  it("a conversa mais recente do contato no setor do token, ou sem setor: do alcance", async () => {
    ultimaDoContato = CONVERSAS[CONV_A]!;
    expect(await atendimentoDoContatoNoAlcance(ctxCom(restrito([SETOR_A])), "k1")).toBe(true);
    ultimaDoContato = CONVERSAS[CONV_SEM_SETOR]!;
    expect(await atendimentoDoContatoNoAlcance(ctxCom(restrito([SETOR_A])), "k1")).toBe(true);
  });

  it("a conversa que o atendimento escolheria é de OUTRO setor: fora do alcance (agendar ia GRAVAR nela)", async () => {
    ultimaDoContato = CONVERSAS[CONV_B]!;
    expect(await atendimentoDoContatoNoAlcance(ctxCom(restrito([SETOR_A])), "k1")).toBe(false);
  });

  it("contato SEM conversa: o atendimento cria uma, sem setor: do alcance", async () => {
    ultimaDoContato = null;
    expect(await atendimentoDoContatoNoAlcance(ctxCom(restrito([SETOR_A])), "k1")).toBe(true);
  });

  it("isolamento desligado, empresa inteira e runtime nativo: do alcance, SEM leitura de conversa", async () => {
    ultimaDoContato = CONVERSAS[CONV_B]!;
    isolamentoLigado = false;
    expect(await atendimentoDoContatoNoAlcance(ctxCom(restrito([SETOR_A])), "k1")).toBe(true);
    leituras = [];
    for (const ator of [empresaInteira, nativo]) expect(await atendimentoDoContatoNoAlcance(ctxCom(ator), "k1")).toBe(true);
    expect(leituras).toEqual([]);
  });

  it("FALHA FECHADA: organização ilegível propaga", async () => {
    falhaNaOrganizacao = true;
    await expect(atendimentoDoContatoNoAlcance(ctxCom(restrito([SETOR_A])), "k1")).rejects.toThrow();
  });
});
