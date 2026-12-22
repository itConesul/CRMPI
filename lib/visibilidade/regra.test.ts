import { describe, expect, it } from "vitest";

import type { Role } from "@/lib/auth/types";

import {
  podeVerConversa,
  podeVerLead,
  regraEfetiva,
  type AlcanceDoToken,
  type AtorDeVisibilidade,
  type ContextoDaOrganizacao,
  type ModoDeVisibilidade,
} from "./regra";

/**
 * T3.4 / CA-2 (`docs/specs/sdd/67-t3-4-filtro-de-setor-no-servidor/03-testes.md`).
 *
 * A tabela de verdade é ESCRITA À MÃO, linha a linha, a partir de `fn_can_view_conversation` /
 * `fn_can_view_lead` (`supabase/baseline.sql:5522` e `:5706`) e da §2.2 do design. Ela não é gerada pelo
 * mesmo laço que a implementação: uma tabela derivada do código só provaria que o código concorda com ele
 * mesmo. Quem prova a concordância com o BANCO é o invariante `tests/invariants/visibilidade-ts-igual-sql`.
 */

const ORG = "11111111-1111-4111-8111-111111111111";
const EU = "22222222-2222-4222-8222-222222222222";
const OUTRO = "33333333-3333-4333-8333-333333333333";
const SETOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SETOR_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function usuario(papel: Role | null, setores: string[] = []): AtorDeVisibilidade {
  return { tipo: "usuario", userId: EU, organizationId: ORG, papel, setores };
}
function ctx(modo: ModoDeVisibilidade, setorLigado = false): ContextoDaOrganizacao {
  return { modo, setorLigado };
}

describe("podeVerConversa — interruptor de setor DESLIGADO (o banco de hoje, RF-6)", () => {
  // [descrição, papel, modo, dono da conversa, esperado]
  const casos: Array<[string, Role | null, ModoDeVisibilidade, string | null, boolean]> = [
    ["papel ausente nega", null, "all", null, false],
    ["papel ausente nega mesmo sendo dono", null, "all", EU, false],
    ["viewer vê tudo (hoje o banco o deixa ver tudo)", "viewer", "own", OUTRO, true],
    ["manager vê tudo", "manager", "own", OUTRO, true],
    ["admin vê tudo", "admin", "own", OUTRO, true],
    ["agent dono vê, mesmo em own", "agent", "own", EU, true],
    ["agent não dono em all vê", "agent", "all", OUTRO, true],
    ["agent não dono em all vê conversa sem dono", "agent", "all", null, true],
    ["agent não dono em own_and_unassigned vê a SEM dono", "agent", "own_and_unassigned", null, true],
    ["agent não dono em own_and_unassigned NÃO vê a de outro", "agent", "own_and_unassigned", OUTRO, false],
    ["agent em own NÃO vê a sem dono", "agent", "own", null, false],
    ["agent em own NÃO vê a de outro", "agent", "own", OUTRO, false],
    // `ai_operator` não é usuário: o banco o trata fora da lista viewer/manager/admin, igual a `agent`.
    ["ai_operator segue a regra do agent (own: nega a de outro)", "ai_operator", "own", OUTRO, false],
  ];
  it.each(casos)("%s", (_d, papel, modo, dono, esperado) => {
    expect(podeVerConversa(usuario(papel), ctx(modo), { assignedToUserId: dono, departmentId: null })).toBe(esperado);
  });

  it("o setor da conversa é IGNORADO com o interruptor desligado", () => {
    // agent em own, conversa de setor que ele não integra, dono é outro: nega pelo modo, não pelo setor.
    expect(podeVerConversa(usuario("agent"), ctx("all"), { assignedToUserId: OUTRO, departmentId: SETOR_B })).toBe(true);
  });
});

describe("podeVerConversa — interruptor de setor LIGADO (Q5, Q10, decisão C)", () => {
  const ligado = (modo: ModoDeVisibilidade) => ctx(modo, true);

  it("manager e admin veem de qualquer setor", () => {
    for (const papel of ["manager", "admin"] as const) {
      expect(podeVerConversa(usuario(papel), ligado("own"), { assignedToUserId: OUTRO, departmentId: SETOR_B })).toBe(true);
    }
  });

  it("viewer vê a conversa SEM setor (Q10)", () => {
    expect(podeVerConversa(usuario("viewer", [SETOR_A]), ligado("own"), { assignedToUserId: OUTRO, departmentId: null })).toBe(true);
  });
  it("viewer vê a conversa de um setor SEU (decisão C)", () => {
    expect(podeVerConversa(usuario("viewer", [SETOR_A]), ligado("own"), { assignedToUserId: OUTRO, departmentId: SETOR_A })).toBe(true);
  });
  it("viewer NÃO vê a conversa de setor alheio", () => {
    expect(podeVerConversa(usuario("viewer", [SETOR_A]), ligado("all"), { assignedToUserId: OUTRO, departmentId: SETOR_B })).toBe(false);
  });
  it("viewer sem nenhum setor só vê as conversas sem setor", () => {
    expect(podeVerConversa(usuario("viewer", []), ligado("all"), { assignedToUserId: null, departmentId: SETOR_A })).toBe(false);
    expect(podeVerConversa(usuario("viewer", []), ligado("all"), { assignedToUserId: null, departmentId: null })).toBe(true);
  });

  it("agent DONO vê mesmo de setor alheio: o dono vem antes do setor (Q5)", () => {
    expect(podeVerConversa(usuario("agent", [SETOR_A]), ligado("own"), { assignedToUserId: EU, departmentId: SETOR_B })).toBe(true);
  });
  it("agent não dono NÃO vê setor alheio, nem em all", () => {
    expect(podeVerConversa(usuario("agent", [SETOR_A]), ligado("all"), { assignedToUserId: OUTRO, departmentId: SETOR_B })).toBe(false);
  });
  it("agent não dono, setor alheio, conversa SEM dono: não vê (o setor barra antes do modo)", () => {
    expect(podeVerConversa(usuario("agent", [SETOR_A]), ligado("own_and_unassigned"), { assignedToUserId: null, departmentId: SETOR_B })).toBe(false);
  });
  it("agent não dono, setor seu: cai no modo (all vê, own_and_unassigned só a sem dono, own nega)", () => {
    const c = (dono: string | null) => ({ assignedToUserId: dono, departmentId: SETOR_A });
    expect(podeVerConversa(usuario("agent", [SETOR_A]), ligado("all"), c(OUTRO))).toBe(true);
    expect(podeVerConversa(usuario("agent", [SETOR_A]), ligado("own_and_unassigned"), c(OUTRO))).toBe(false);
    expect(podeVerConversa(usuario("agent", [SETOR_A]), ligado("own_and_unassigned"), c(null))).toBe(true);
    expect(podeVerConversa(usuario("agent", [SETOR_A]), ligado("own"), c(null))).toBe(false);
  });
  it("agent não dono, conversa SEM setor: cai direto no modo", () => {
    expect(podeVerConversa(usuario("agent", []), ligado("all"), { assignedToUserId: OUTRO, departmentId: null })).toBe(true);
    expect(podeVerConversa(usuario("agent", []), ligado("own"), { assignedToUserId: OUTRO, departmentId: null })).toBe(false);
  });
  it("papel ausente continua negando", () => {
    expect(podeVerConversa(usuario(null, [SETOR_A]), ligado("all"), { assignedToUserId: EU, departmentId: SETOR_A })).toBe(false);
  });
});

describe("podeVerLead — espelho de fn_can_view_lead (sem setor, nunca)", () => {
  const casos: Array<[string, Role | null, ModoDeVisibilidade, string | null, boolean]> = [
    ["papel ausente nega", null, "all", EU, false],
    ["viewer vê", "viewer", "own", OUTRO, true],
    ["manager vê", "manager", "own", OUTRO, true],
    ["agent dono do lead vê", "agent", "own", EU, true],
    ["agent em all vê o de outro", "agent", "all", OUTRO, true],
    ["agent em own_and_unassigned vê o lead SEM dono", "agent", "own_and_unassigned", null, true],
    ["agent em own_and_unassigned NÃO vê o lead de outro", "agent", "own_and_unassigned", OUTRO, false],
    ["agent em own NÃO vê o lead sem dono", "agent", "own", null, false],
  ];
  it.each(casos)("%s", (_d, papel, modo, dono, esperado) => {
    expect(podeVerLead(usuario(papel), ctx(modo), { ownerUserId: dono })).toBe(esperado);
  });

  it("o interruptor de setor NÃO muda a decisão do lead", () => {
    const l = { ownerUserId: OUTRO };
    expect(podeVerLead(usuario("agent", []), ctx("all", true), l)).toBe(podeVerLead(usuario("agent", []), ctx("all", false), l));
    expect(podeVerLead(usuario("viewer", []), ctx("own", true), l)).toBe(true);
  });
});

describe("ator sistema (RF-4, CA-5)", () => {
  it("vê tudo, com motivo", () => {
    const sistema: AtorDeVisibilidade = { tipo: "sistema", motivo: "cron de teste" };
    expect(podeVerConversa(sistema, ctx("own", true), { assignedToUserId: OUTRO, departmentId: SETOR_B })).toBe(true);
    expect(podeVerLead(sistema, ctx("own", true), { ownerUserId: OUTRO })).toBe(true);
  });
  it("sem motivo é recusado em tempo de execução (forçado com `as never`)", () => {
    const sem = { tipo: "sistema", motivo: "" } as never;
    expect(() => podeVerConversa(sem, ctx("all"), { assignedToUserId: null, departmentId: null })).toThrow(/motivo/);
    expect(() => regraEfetiva(sem, ctx("all"))).toThrow(/motivo/);
  });
  it("sem motivo não compila", () => {
    // @ts-expect-error `motivo` é obrigatório; se o tipo afrouxar, esta linha vira erro de compilação
    const _sem: AtorDeVisibilidade = { tipo: "sistema" };
    expect(_sem).toBeDefined();
  });
});

describe("regraEfetiva — a regra normalizada que os renderizadores traduzem", () => {
  it("manager, admin e sistema: tudo", () => {
    expect(regraEfetiva(usuario("manager"), ctx("own", true))).toEqual({ tipo: "tudo" });
    expect(regraEfetiva(usuario("admin"), ctx("own"))).toEqual({ tipo: "tudo" });
    expect(regraEfetiva({ tipo: "sistema", motivo: "x" }, ctx("own"))).toEqual({ tipo: "tudo" });
  });
  it("papel ausente: nada", () => {
    expect(regraEfetiva(usuario(null), ctx("all"))).toEqual({ tipo: "nada" });
  });
  it("viewer com setor desligado: tudo; ligado: só sem setor e os seus", () => {
    expect(regraEfetiva(usuario("viewer", [SETOR_A]), ctx("own"))).toEqual({ tipo: "tudo" });
    expect(regraEfetiva(usuario("viewer", [SETOR_A]), ctx("own", true))).toEqual({
      tipo: "filtrada", donoId: null, modo: "tudo", setores: [SETOR_A],
    });
  });
  it("viewer ligado, dimensão lead: o setor é ignorado, então tudo", () => {
    expect(regraEfetiva(usuario("viewer", [SETOR_A]), ctx("own", true), "lead")).toEqual({ tipo: "tudo" });
  });
  it("agent em all, desligado: tudo; em own: só o dono; em own_and_unassigned: dono ou sem dono", () => {
    expect(regraEfetiva(usuario("agent"), ctx("all"))).toEqual({ tipo: "tudo" });
    expect(regraEfetiva(usuario("agent"), ctx("own"))).toEqual({ tipo: "filtrada", donoId: EU, modo: "nada", setores: null });
    expect(regraEfetiva(usuario("agent"), ctx("own_and_unassigned"))).toEqual({
      tipo: "filtrada", donoId: EU, modo: "sem_dono", setores: null,
    });
  });
  it("agent ligado: o dono OU (setor seu E modo)", () => {
    expect(regraEfetiva(usuario("agent", [SETOR_A, SETOR_B]), ctx("all", true))).toEqual({
      tipo: "filtrada", donoId: EU, modo: "tudo", setores: [SETOR_A, SETOR_B],
    });
  });
  it("agent ligado, dimensão lead: o setor é ignorado", () => {
    expect(regraEfetiva(usuario("agent", [SETOR_A]), ctx("all", true), "lead")).toEqual({ tipo: "tudo" });
  });
});

/**
 * T3.6 / T2 / CA-4 (`docs/specs/sdd/67-t3-6-mcp-com-departamento/03-testes.md`): o ator `token` (MCP por HTTP).
 * Tabela escrita à mão a partir de `02-design.md` §2.2. O token não tem usuário: `visibility_mode` NÃO se aplica,
 * e o papel do token não amplia o que ele VÊ.
 */
describe("ator `token` (T3.6, CA-4)", () => {
  const TOKEN = "44444444-4444-4444-8444-444444444444";
  const token = (alcance: AlcanceDoToken): AtorDeVisibilidade => ({
    tipo: "token",
    tokenId: TOKEN,
    organizationId: ORG,
    alcance,
  });
  const conversa = (departmentId: string | null, dono: string | null = null) => ({ assignedToUserId: dono, departmentId });

  it("isolamento DESLIGADO: qualquer alcance vê tudo (RF-6, como hoje)", () => {
    for (const alcance of ["organizacao", { setores: [SETOR_A] }, { setores: [] }] as const) {
      expect(regraEfetiva(token(alcance), ctx("own", false))).toEqual({ tipo: "tudo" });
      expect(podeVerConversa(token(alcance), ctx("own", false), conversa(SETOR_B, OUTRO))).toBe(true);
    }
  });

  it("isolamento LIGADO, empresa inteira: vê tudo", () => {
    expect(regraEfetiva(token("organizacao"), ctx("own", true))).toEqual({ tipo: "tudo" });
    expect(podeVerConversa(token("organizacao"), ctx("own", true), conversa(SETOR_B, OUTRO))).toBe(true);
  });

  it("isolamento LIGADO, setores: vê a conversa sem setor e a de um dos seus, e NÃO a de outro setor", () => {
    const t = token({ setores: [SETOR_A] });
    expect(podeVerConversa(t, ctx("own", true), conversa(null))).toBe(true);
    expect(podeVerConversa(t, ctx("own", true), conversa(SETOR_A))).toBe(true);
    expect(podeVerConversa(t, ctx("own", true), conversa(SETOR_B))).toBe(false);
  });

  it("isolamento LIGADO, lista vazia: só a conversa sem setor", () => {
    const t = token({ setores: [] });
    expect(podeVerConversa(t, ctx("own", true), conversa(null))).toBe(true);
    expect(podeVerConversa(t, ctx("own", true), conversa(SETOR_A))).toBe(false);
  });

  it("`visibility_mode` não se aplica ao token: em `own`, a conversa de OUTRA pessoa no setor dele é visível", () => {
    const t = token({ setores: [SETOR_A] });
    for (const modo of ["all", "own_and_unassigned", "own"] as const) {
      expect(podeVerConversa(t, ctx(modo, true), conversa(SETOR_A, OUTRO))).toBe(true);
    }
  });

  it("dimensão lead: o token vê como hoje, sem setor (T3.6 §2.2)", () => {
    expect(regraEfetiva(token({ setores: [SETOR_A] }), ctx("own", true), "lead")).toEqual({ tipo: "tudo" });
    expect(podeVerLead(token({ setores: [] }), ctx("own", true), { ownerUserId: OUTRO })).toBe(true);
  });

  it("a regra entregue ao filtro é dados puros: setores do token, sem dono", () => {
    expect(regraEfetiva(token({ setores: [SETOR_A, SETOR_B] }), ctx("own", true))).toEqual({
      tipo: "filtrada", donoId: null, modo: "tudo", setores: [SETOR_A, SETOR_B],
    });
  });
});

describe("migration 0286 · funil segue o departamento (isolamento ligado, acesso por unidade desligado)", () => {
  const ctx: ContextoDaOrganizacao = { modo: "all", setorLigado: true };
  const usuario = (papel: Role, funisDoSetor?: string[]): AtorDeVisibilidade => ({
    tipo: "usuario",
    userId: "u",
    organizationId: "o",
    papel,
    setores: ["d-para"],
    ...(funisDoSetor ? { funisDoSetor } : {}),
  });
  const lead = (pipelineId: string | null) => ({ ownerUserId: null, pipelineId });

  it("atendente e leitor veem só os funis do seu departamento", () => {
    for (const papel of ["agent", "viewer"] as const) {
      expect(podeVerLead(usuario(papel, ["p-para"]), ctx, lead("p-para")), papel).toBe(true);
      expect(podeVerLead(usuario(papel, ["p-para"]), ctx, lead("p-fin")), papel).toBe(false);
    }
  });

  it("sem a lista carregada, falha fechada", () => {
    expect(podeVerLead(usuario("agent"), ctx, lead("p-para"))).toBe(false);
  });

  it("gerente e admin veem todos; lead sem funil segue aberto", () => {
    for (const papel of ["manager", "admin"] as const) expect(podeVerLead(usuario(papel), ctx, lead("p-fin")), papel).toBe(true);
    expect(podeVerLead(usuario("agent", []), ctx, lead(null))).toBe(true);
  });

  it("isolamento desligado: nada muda", () => {
    expect(podeVerLead(usuario("agent", []), { modo: "all", setorLigado: false }, lead("p-fin"))).toBe(true);
  });
});
