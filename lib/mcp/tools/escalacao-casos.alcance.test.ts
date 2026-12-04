/**
 * Os CASOS HUMANOS no MCP respeitam o alcance do token (#67, T3.6, T4): `crm_list_human_cases`, `crm_get_human_case`,
 * `crm_add_case_note` e `crm_close_human_case`. A visibilidade do caso é a da CONVERSA dele. As duas escritas usam SQL direto
 * (`pg`), fora do client do contexto: a guarda tem de vir ANTES do pool.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AtorDeVisibilidade } from "@/lib/visibilidade/regra";

const ORG = "22222222-2222-4222-8222-222222222222";
const SETOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SETOR_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CASO_A = "ca000000-0000-4000-8000-00000000000a";
const CASO_B = "ca000000-0000-4000-8000-00000000000b";
const CASO_SEM_SETOR = "ca000000-0000-4000-8000-00000000000c";
const CASO_SEM_CONVERSA = "ca000000-0000-4000-8000-00000000000d";
const CASO_CONVERSA_SUMIDA = "ca000000-0000-4000-8000-00000000000e";

const listarChamados = vi.fn(async (..._a: unknown[]) => ({ chamados: [], abertos: 0 }));
const lerChamado = vi.fn(async (..._a: unknown[]) => ({ id: "x", conversation_id: "k1", events: [] }));
const lerContinuidadeHumana = vi.fn(async (..._a: unknown[]) => ({ houveAtendimentoHumano: false, resumo: "", pendenciaComOCliente: null, decisoes: [] }));
const registrarNotaDoAgente = vi.fn(async (..._a: unknown[]) => true);
const encerrarChamadoPeloAgente = vi.fn(async (..._a: unknown[]) => true);
const audit = vi.fn(async (..._a: unknown[]) => undefined);
const getRequestPool = vi.fn(() => ({}));

vi.mock("@/lib/escalacao/chamados", () => ({ listarChamados: (...a: unknown[]) => listarChamados(...a), lerChamado: (...a: unknown[]) => lerChamado(...a) }));
vi.mock("@/lib/escalacao/continuidade", () => ({ lerContinuidadeHumana: (...a: unknown[]) => lerContinuidadeHumana(...a) }));
vi.mock("@/lib/agent-engine/agent/human-cases", () => ({
  registrarNotaDoAgente: (...a: unknown[]) => registrarNotaDoAgente(...a),
  encerrarChamadoPeloAgente: (...a: unknown[]) => encerrarChamadoPeloAgente(...a),
}));
vi.mock("@/lib/agent-engine/db/request-pool", () => ({ getRequestPool: () => getRequestPool() }));
vi.mock("@/lib/audit", () => ({ audit: (...a: unknown[]) => audit(...a) }));

const CASOS: Record<string, Record<string, unknown>> = {
  [CASO_A]: { id: CASO_A, conversation_id: "k-a", conversations: { assigned_to_user_id: null, department_id: SETOR_A } },
  [CASO_B]: { id: CASO_B, conversation_id: "k-b", conversations: { assigned_to_user_id: null, department_id: SETOR_B } },
  [CASO_SEM_SETOR]: { id: CASO_SEM_SETOR, conversation_id: "k-s", conversations: { assigned_to_user_id: null, department_id: null } },
  [CASO_SEM_CONVERSA]: { id: CASO_SEM_CONVERSA, conversation_id: null, conversations: null },
  [CASO_CONVERSA_SUMIDA]: { id: CASO_CONVERSA_SUMIDA, conversation_id: "k-x", conversations: null },
};
let isolamentoLigado = true;
let falhaNaOrganizacao = false;
let casosLidos = 0;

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
      if (tabela === "agent_cases") {
        return {
          select: () => ({
            eq: () => ({
              eq: (_c: string, id: string) => ({
                maybeSingle: async () => {
                  casosLidos += 1;
                  return { data: CASOS[id] ?? null, error: null };
                },
              }),
            }),
          }),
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
const empresaInteira: AtorDeVisibilidade = { tipo: "token", tokenId: "t1", organizationId: ORG, alcance: "organizacao" };
const nativo: AtorDeVisibilidade = { tipo: "sistema", motivo: "runtime nativo em processo" };

beforeEach(() => {
  for (const f of [listarChamados, lerChamado, lerContinuidadeHumana, registrarNotaDoAgente, encerrarChamadoPeloAgente, audit, getRequestPool]) f.mockClear();
  isolamentoLigado = true;
  falhaNaOrganizacao = false;
  casosLidos = 0;
});

describe("crm_list_human_cases", () => {
  it("token restrito: o filtro do alcance vai para a CONSULTA (lista e total de abertos)", async () => {
    const { crmListHumanCases } = await import("./escalacao");
    await crmListHumanCases.handler({ state: "abertos", limit: 20 }, ctxCom(restrito([SETOR_A])));
    expect((listarChamados.mock.calls[0]![2] as { filtroDeAlcance: string | null }).filtroDeAlcance).toBe(`department_id.is.null,department_id.in.(${SETOR_A})`);
  });

  it("lista de setores vazia: só os casos de conversa sem setor", async () => {
    const { crmListHumanCases } = await import("./escalacao");
    await crmListHumanCases.handler({ state: "abertos", limit: 20 }, ctxCom(restrito([])));
    expect((listarChamados.mock.calls[0]![2] as { filtroDeAlcance: string | null }).filtroDeAlcance).toBe("department_id.is.null");
  });

  it("isolamento desligado, empresa inteira e runtime nativo: sem filtro", async () => {
    const { crmListHumanCases } = await import("./escalacao");
    isolamentoLigado = false;
    await crmListHumanCases.handler({ state: "abertos", limit: 20 }, ctxCom(restrito([SETOR_A])));
    await crmListHumanCases.handler({ state: "abertos", limit: 20 }, ctxCom(empresaInteira));
    await crmListHumanCases.handler({ state: "abertos", limit: 20 }, ctxCom(nativo));
    expect(listarChamados.mock.calls.map((c) => (c[2] as { filtroDeAlcance: string | null }).filtroDeAlcance)).toEqual([null, null, null]);
  });

  it("FALHA FECHADA: organização ilegível recusa, sem devolver a lista inteira", async () => {
    const { crmListHumanCases } = await import("./escalacao");
    falhaNaOrganizacao = true;
    await expect(crmListHumanCases.handler({ state: "abertos", limit: 20 }, ctxCom(restrito([SETOR_A])))).rejects.toThrow();
    expect(listarChamados).not.toHaveBeenCalled();
  });
});

describe("crm_get_human_case", () => {
  it("caso da conversa do setor do token, e o de conversa sem setor: devolve", async () => {
    const { crmGetHumanCase } = await import("./escalacao");
    for (const id of [CASO_A, CASO_SEM_SETOR]) {
      await expect(crmGetHumanCase.handler({ case_id: id }, ctxCom(restrito([SETOR_A])))).resolves.toBeDefined();
    }
  });

  it("caso de conversa de OUTRO setor: `case_not_found`, IDÊNTICO ao caso que não existe, e nada é lido do caso", async () => {
    const { crmGetHumanCase } = await import("./escalacao");
    const ctx = ctxCom(restrito([SETOR_A]));
    const fora = await crmGetHumanCase.handler({ case_id: CASO_B }, ctx).catch((e) => (e as Error).message);
    const inexistente = await crmGetHumanCase.handler({ case_id: "ca000000-0000-4000-8000-0000000000ff" }, ctx).catch((e) => (e as Error).message);
    expect(fora).toBe("case_not_found");
    expect(fora).toBe(inexistente);
    expect(lerChamado).not.toHaveBeenCalled();
    expect(lerContinuidadeHumana).not.toHaveBeenCalled();
  });

  it("caso SEM conversa ou com a conversa sumida não é do token (só manager+): `case_not_found`", async () => {
    const { crmGetHumanCase } = await import("./escalacao");
    for (const id of [CASO_SEM_CONVERSA, CASO_CONVERSA_SUMIDA]) {
      await expect(crmGetHumanCase.handler({ case_id: id }, ctxCom(restrito([SETOR_A])))).rejects.toThrow("case_not_found");
    }
  });

  it("isolamento desligado, empresa inteira e runtime nativo: sem leitura extra do caso", async () => {
    const { crmGetHumanCase } = await import("./escalacao");
    isolamentoLigado = false;
    await crmGetHumanCase.handler({ case_id: CASO_B }, ctxCom(restrito([SETOR_A])));
    casosLidos = 0;
    for (const ator of [empresaInteira, nativo]) await crmGetHumanCase.handler({ case_id: CASO_B }, ctxCom(ator));
    expect(casosLidos).toBe(0);
  });

  it("FALHA FECHADA: organização ilegível recusa antes de ler o caso", async () => {
    const { crmGetHumanCase } = await import("./escalacao");
    falhaNaOrganizacao = true;
    await expect(crmGetHumanCase.handler({ case_id: CASO_A }, ctxCom(restrito([SETOR_A])))).rejects.toThrow();
    expect(lerChamado).not.toHaveBeenCalled();
  });
});

describe("crm_add_case_note e crm_close_human_case (escrevem por SQL direto)", () => {
  it("caso do alcance: grava a nota e encerra", async () => {
    const { crmAddCaseNote, crmCloseHumanCase } = await import("./escalacao");
    await expect(crmAddCaseNote.handler({ case_id: CASO_A, note: "feito" }, ctxCom(restrito([SETOR_A])))).resolves.toMatchObject({ recorded: true });
    await expect(
      crmCloseHumanCase.handler({ case_id: CASO_A, outcome: "resolvido", note: "ok" }, ctxCom(restrito([SETOR_A]))),
    ).resolves.toMatchObject({ closed: true });
  });

  it("caso de OUTRO setor: `case_not_open` (o erro do inexistente), e NEM O POOL É ABERTO: nada é gravado nem auditado", async () => {
    const { crmAddCaseNote, crmCloseHumanCase } = await import("./escalacao");
    const ctx = ctxCom(restrito([SETOR_A]));
    await expect(crmAddCaseNote.handler({ case_id: CASO_B, note: "x" }, ctx)).rejects.toThrow("case_not_open");
    await expect(crmCloseHumanCase.handler({ case_id: CASO_B, outcome: "resolvido", note: "x" }, ctx)).rejects.toThrow("case_not_open");
    expect(getRequestPool).not.toHaveBeenCalled();
    expect(registrarNotaDoAgente).not.toHaveBeenCalled();
    expect(encerrarChamadoPeloAgente).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("o erro de fora do alcance é IDÊNTICO ao do caso inexistente, nas duas escritas", async () => {
    const { crmAddCaseNote, crmCloseHumanCase } = await import("./escalacao");
    const ctx = ctxCom(restrito([SETOR_A]));
    const inexistente = "ca000000-0000-4000-8000-0000000000ff";
    const nota = (id: string) => crmAddCaseNote.handler({ case_id: id, note: "x" }, ctx).catch((e) => (e as Error).message);
    const fecha = (id: string) => crmCloseHumanCase.handler({ case_id: id, outcome: "resolvido", note: "x" }, ctx).catch((e) => (e as Error).message);
    expect(await nota(CASO_B)).toBe(await nota(inexistente));
    expect(await fecha(CASO_B)).toBe(await fecha(inexistente));
  });

  it("isolamento desligado e runtime nativo: escreve como hoje, em qualquer setor", async () => {
    const { crmAddCaseNote } = await import("./escalacao");
    isolamentoLigado = false;
    await crmAddCaseNote.handler({ case_id: CASO_B, note: "x" }, ctxCom(restrito([SETOR_A])));
    await crmAddCaseNote.handler({ case_id: CASO_B, note: "x" }, ctxCom(nativo));
    expect(registrarNotaDoAgente).toHaveBeenCalledTimes(2);
  });

  it("FALHA FECHADA: organização ilegível recusa a escrita", async () => {
    const { crmAddCaseNote } = await import("./escalacao");
    falhaNaOrganizacao = true;
    await expect(crmAddCaseNote.handler({ case_id: CASO_A, note: "x" }, ctxCom(restrito([SETOR_A])))).rejects.toThrow();
    expect(registrarNotaDoAgente).not.toHaveBeenCalled();
  });
});
