import { describe, expect, it } from "vitest";

import type { SupabaseClient } from "@supabase/supabase-js";

import { carregarAtor, carregarAtores, carregarContexto } from "./carregar";
import { podeVerConversa, podeVerFunil, podeVerLead, regraEfetiva, type AtorDeVisibilidade, type ContextoDaOrganizacao } from "./regra";

/**
 * Spec 263, PR4a: o ESPELHO em TypeScript da regra por unidade e por funil. A fonte é o SQL (0262); quem prova que as duas
 * concordam é `tests/invariants/visibilidade-por-unidade.test.ts` no banco. Aqui: a regra pura, o carregamento em lote e
 * a falha FECHADA.
 */
const ORG = "11111111-1111-4111-8111-111111111111";
const U = "22222222-2222-4222-8222-222222222222";
const P_A = "aaaaaaaa-0000-4000-8000-000000000001";
const P_B = "aaaaaaaa-0000-4000-8000-000000000002";
const P_LEGADO = "aaaaaaaa-0000-4000-8000-000000000003";
const D_A = "bbbbbbbb-0000-4000-8000-000000000001";
const D_B = "bbbbbbbb-0000-4000-8000-000000000002";
const UN_A = "cccccccc-0000-4000-8000-000000000001";
const UN_B = "cccccccc-0000-4000-8000-000000000002";

const desligado: ContextoDaOrganizacao = { modo: "all", setorLigado: false };
const ligado: ContextoDaOrganizacao = { modo: "all", setorLigado: false, unidadesLigado: true };
const usuario = (papel: "admin" | "manager" | "agent" | "viewer", extra: Partial<Extract<AtorDeVisibilidade, { tipo: "usuario" }>> = {}): AtorDeVisibilidade => ({
  tipo: "usuario", userId: U, organizationId: ORG, papel, setores: [], ...extra,
});

describe("podeVerFunil / podeVerLead (regra pura)", () => {
  it("DESLIGADO: todo papel vê todo funil (comportamento de hoje)", () => {
    for (const papel of ["admin", "manager", "agent", "viewer"] as const) {
      expect(podeVerFunil(usuario(papel), desligado, P_A)).toBe(true);
      expect(podeVerLead(usuario(papel), desligado, { ownerUserId: null, pipelineId: P_B })).toBe(true);
    }
  });

  it("LIGADO: admin vê tudo; os demais só os funis da lista; lista ausente = nenhum", () => {
    expect(podeVerFunil(usuario("admin"), ligado, P_B)).toBe(true);
    expect(podeVerFunil(usuario("agent", { funis: [P_A] }), ligado, P_A)).toBe(true);
    expect(podeVerFunil(usuario("agent", { funis: [P_A] }), ligado, P_B)).toBe(false);
    expect(podeVerFunil(usuario("viewer", { funis: [P_A] }), ligado, P_B)).toBe(false);
    expect(podeVerFunil(usuario("manager", { funis: [P_A, P_LEGADO] }), ligado, P_LEGADO)).toBe(true);
    expect(podeVerFunil(usuario("agent"), ligado, P_A)).toBe(false); // falha fechada
    expect(podeVerFunil(usuario("agent", { funis: [P_A] }), ligado, null)).toBe(false);
  });

  it("LIGADO: papel nulo nega; sistema e token seguem a regra de hoje", () => {
    expect(podeVerFunil({ ...(usuario("agent") as Extract<AtorDeVisibilidade, { tipo: "usuario" }>), papel: null }, ligado, P_A)).toBe(false);
    expect(podeVerFunil({ tipo: "sistema", motivo: "cron" }, ligado, P_B)).toBe(true);
    expect(podeVerFunil({ tipo: "token", tokenId: "t", organizationId: ORG, alcance: "organizacao" }, ligado, P_B)).toBe(true);
  });

  it("o card exige o funil E a regra de hoje (dono/visibility_mode)", () => {
    const agente = usuario("agent", { funis: [P_A] });
    const modoOwn: ContextoDaOrganizacao = { ...ligado, modo: "own" };
    expect(podeVerLead(agente, modoOwn, { ownerUserId: U, pipelineId: P_A })).toBe(true);
    expect(podeVerLead(agente, modoOwn, { ownerUserId: null, pipelineId: P_A })).toBe(false);
    expect(podeVerLead(agente, modoOwn, { ownerUserId: U, pipelineId: P_B })).toBe(false); // Q-8: dono sem o funil não vê
  });
});

describe("conversa do gerente por unidade", () => {
  it("DESLIGADO: gerente vê tudo (regra `tudo`)", () => {
    expect(regraEfetiva(usuario("manager"), desligado, "conversa")).toEqual({ tipo: "tudo" });
  });

  it("LIGADO: gerente vê as conversas de departamento que alcança, e NÃO as de outro", () => {
    const g = usuario("manager", { setoresDoGerente: [D_A], setoresComUnidade: [D_A, D_B] });
    expect(podeVerConversa(g, ligado, { assignedToUserId: null, departmentId: D_A })).toBe(true);
    expect(podeVerConversa(g, ligado, { assignedToUserId: null, departmentId: D_B })).toBe(false);
  });

  it("LIGADO, D-4 (0285): conversa sem departamento ou de departamento sem unidade é só do admin", () => {
    const SEM_UNIDADE = "dddddddd-0000-4000-8000-00000000000f";
    const g = usuario("manager", { setoresDoGerente: [D_A, SEM_UNIDADE], setoresComUnidade: [D_A, D_B] });
    expect(podeVerConversa(g, ligado, { assignedToUserId: null, departmentId: null })).toBe(false);
    expect(podeVerConversa(g, ligado, { assignedToUserId: null, departmentId: SEM_UNIDADE })).toBe(false);
    const a = usuario("agent", { setores: [D_A], setoresComUnidade: [D_A, D_B] });
    // nem a conversa da qual é responsável, se ela não tem unidade: a linha vem antes do dono, como no SQL
    expect(podeVerConversa(a, { ...ligado, modo: "all" }, { assignedToUserId: a.tipo === "usuario" ? a.userId : null, departmentId: null })).toBe(false);
    expect(podeVerConversa(usuario("admin"), ligado, { assignedToUserId: null, departmentId: null })).toBe(true);
  });

  it("LIGADO sem as listas carregadas: nenhuma conversa (falha fechada, nunca `tudo`)", () => {
    const g = usuario("manager");
    expect(podeVerConversa(g, ligado, { assignedToUserId: null, departmentId: D_A })).toBe(false);
    expect(podeVerConversa(g, ligado, { assignedToUserId: null, departmentId: null })).toBe(false);
  });

  it("o admin segue vendo tudo; o card do gerente NÃO usa a lista de setores (dimensão lead)", () => {
    expect(regraEfetiva(usuario("admin"), ligado, "conversa")).toEqual({ tipo: "tudo" });
    expect(regraEfetiva(usuario("manager", { setoresDoGerente: [] }), ligado, "lead")).toEqual({ tipo: "tudo" });
  });
});

type Resposta = { data: unknown; error: { message: string } | null };
function falso(respostas: Record<string, Resposta>) {
  const chamadas: string[] = [];
  const db = {
    from(tabela: string) {
      chamadas.push(tabela);
      const resp = respostas[tabela] ?? { data: null, error: { message: `tabela inesperada: ${tabela}` } };
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "is"]) q[m] = () => q;
      q.maybeSingle = () => Promise.resolve(resp);
      q.then = (ok: (v: Resposta) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resp).then(ok, ko);
      return q;
    },
  } as unknown as SupabaseClient;
  return { db, chamadas };
}
const ok = (data: unknown): Resposta => ({ data, error: null });

describe("carregarContexto: o interruptor de unidades", () => {
  it("só `enabled === true` liga; a chave só aparece LIGADA (contexto de quem não ligou é idêntico ao de antes)", async () => {
    const ligou = falso({ organizations: ok({ settings: { unit_access: { enabled: true } } }) });
    await expect(carregarContexto(ligou.db, ORG)).resolves.toMatchObject({ unidadesLigado: true });
    for (const enabled of ["true", 1, {}, null]) {
      const nao = falso({ organizations: ok({ settings: { unit_access: { enabled } } }) });
      expect(await carregarContexto(nao.db, ORG)).not.toHaveProperty("unidadesLigado");
    }
  });
});

describe("carregarAtor / carregarAtores com o interruptor ligado", () => {
  const tabelas = {
    user_organizations: ok([{ user_id: "g", role: "manager" }, { user_id: "a", role: "agent" }, { user_id: "v", role: "viewer" }, { user_id: "x", role: "admin" }]),
    department_members: ok([]),
    manager_units: ok([{ user_id: "g", unit_id: UN_A }]),
    departments: ok([{ id: D_A, unit_id: UN_A }, { id: D_B, unit_id: UN_B }, { id: "d-solto", unit_id: null }]),
    crm_pipelines: ok([{ id: P_A, department_id: D_A }, { id: P_B, department_id: D_B }, { id: P_LEGADO, department_id: null }]),
    user_pipeline_access: ok([{ user_id: "a", pipeline_id: P_A }]),
  };

  it("gerente: departamentos sem unidade + os da unidade dele; funis do mesmo recorte + o sem departamento", async () => {
    const { db } = falso(tabelas);
    const mapa = await carregarAtores(db, ORG, ["g", "a", "v", "x"], ligado);
    const g = mapa.get("g") as Extract<AtorDeVisibilidade, { tipo: "usuario" }>;
    expect([...(g.setoresDoGerente ?? [])].sort()).toEqual([D_A, "d-solto"].sort());
    expect([...(g.funis ?? [])].sort()).toEqual([P_A, P_LEGADO].sort());
  });

  it("atendente: só os funis liberados; viewer sem linha: nenhum; admin: nada a carregar", async () => {
    const { db } = falso(tabelas);
    const mapa = await carregarAtores(db, ORG, ["g", "a", "v", "x"], ligado);
    expect((mapa.get("a") as unknown as { funis: string[] }).funis).toEqual([P_A]);
    expect((mapa.get("v") as unknown as { funis: string[] }).funis).toEqual([]);
    expect(mapa.get("x")).not.toHaveProperty("funis");
  });

  it("DESLIGADO (ou sem contexto): nenhuma consulta nova e o ator é idêntico ao de antes", async () => {
    const { db, chamadas } = falso(tabelas);
    const mapa = await carregarAtores(db, ORG, ["g", "a"], desligado);
    expect(chamadas.sort()).toEqual(["department_members", "user_organizations"]);
    expect(mapa.get("g")).toEqual({ tipo: "usuario", userId: "g", organizationId: ORG, papel: "manager", setores: [] });
    const { db: db2, chamadas: c2 } = falso(tabelas);
    await carregarAtores(db2, ORG, ["g"]);
    expect(c2.sort()).toEqual(["department_members", "user_organizations"]);
  });

  it("carregarAtor (uma pessoa) segue a mesma regra", async () => {
    const { db } = falso(tabelas);
    const ator = (await carregarAtor(db, { organizationId: ORG, userId: "a", papel: "agent", contexto: ligado })) as unknown as { funis: string[] };
    expect(ator.funis).toEqual([P_A]);
  });

  it("FALHA FECHADA: erro ao ler o alcance LANÇA", async () => {
    const { db } = falso({ ...tabelas, manager_units: { data: null, error: { message: "boom" } } });
    await expect(carregarAtores(db, ORG, ["g"], ligado)).rejects.toThrow(/alcance|boom/);
    const { db: db2 } = falso({ ...tabelas, user_pipeline_access: { data: null, error: { message: "boom" } } });
    await expect(carregarAtores(db2, ORG, ["a"], ligado)).rejects.toThrow(/acesso|boom/);
  });
});
