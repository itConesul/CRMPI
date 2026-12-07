/**
 * `substituir` (spec 263, PR3): valida ANTES de escrever, inclui o que falta, tira o que sobra, não audita sem efeito.
 * O dublê aplica os filtros de verdade e registra cada escrita com seus filtros: o que se prova aqui é a emissão
 * (organization_id em toda escrita, nenhuma escrita quando a lista é inválida), não o dublê.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { audit } from "@/lib/audit";

import { setManagerUnits, setPipelineAccess } from "./vinculos";

vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const ORG = "22222222-2222-4222-8222-222222222222";
const ATOR = "11111111-1111-4111-8111-111111111111";
const FUNIL = "44444444-4444-4444-8444-444444444444";
const U1 = "a1111111-1111-4111-8111-111111111111";
const U2 = "a2222222-2222-4222-8222-222222222222";
const U3 = "a3333333-3333-4333-8333-333333333333";
const FORA = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const ctx = { organizationId: ORG, userId: ATOR, requestId: "req-1" };

type Linha = Record<string, unknown>;

const MODOS: Record<string, { tabela: string; fixa: string; lista: string }> = {
  funil_pessoas: { tabela: "user_pipeline_access", fixa: "pipeline_id", lista: "user_id" },
  pessoa_funis: { tabela: "user_pipeline_access", fixa: "user_id", lista: "pipeline_id" },
  gerente_unidades: { tabela: "manager_units", fixa: "user_id", lista: "unit_id" },
};

function banco(tabelas: Record<string, Linha[]>, opts: { erroNaFuncao?: boolean } = {}) {
  const escritas: Array<{ tipo: string; tabela: string; dados: unknown; filtros: Array<[string, unknown]> }> = [];
  /** `fn_substituir_vinculos_acesso`: o dublê faz a troca inteira (ou nada) como a função faz numa transação. */
  const rpc = async (nome: string, a: Record<string, unknown>) => {
    escritas.push({ tipo: "rpc", tabela: nome, dados: a, filtros: [] });
    if (opts.erroNaFuncao) return { data: null, error: { message: "banco fora" } };
    const m = MODOS[a.p_modo as string]!;
    const ids = [...new Set(a.p_ids as string[])];
    const atuais = (tabelas[m.tabela] ?? [])
      .filter((l) => l.organization_id === a.p_organization_id && l[m.fixa] === a.p_fixa)
      .map((l) => l[m.lista] as string);
    const added = ids.filter((i) => !atuais.includes(i));
    const removed = atuais.filter((i) => !ids.includes(i));
    tabelas[m.tabela] = (tabelas[m.tabela] ?? []).filter(
      (l) => !(l.organization_id === a.p_organization_id && l[m.fixa] === a.p_fixa && removed.includes(l[m.lista] as string)),
    );
    for (const i of added) {
      (tabelas[m.tabela] ??= []).push({ organization_id: a.p_organization_id, [m.fixa]: a.p_fixa, [m.lista]: i, granted_by: a.p_granted_by });
    }
    return { data: { ids, added, removed }, error: null };
  };
  const from = (tabela: string) => {
    const filtros: Array<[string, unknown]> = [];
    const inc: Array<[string, unknown[]]> = [];
    let op: "select" | "insert" | "delete" = "select";
    let dados: unknown = null;
    const casa = () =>
      (tabelas[tabela] ?? []).filter(
        (l) => filtros.every(([c, v]) => (l[c] ?? null) === v) && inc.every(([c, vs]) => vs.includes(l[c])),
      );
    const api: Record<string, unknown> = {
      select: () => api,
      insert: (d: unknown) => ((op = "insert"), (dados = d), api),
      delete: () => ((op = "delete"), api),
      eq: (c: string, v: unknown) => (filtros.push([c, v]), api),
      is: (c: string, v: unknown) => (filtros.push([c, v]), api),
      in: (c: string, v: unknown[]) => (inc.push([c, v]), api),
      maybeSingle: async () => ({ data: casa()[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown) => {
        if (op === "insert") {
          escritas.push({ tipo: "insert", tabela, dados, filtros: [] });
          (tabelas[tabela] ??= []).push(...(dados as Linha[]));
          return Promise.resolve({ data: null, error: null }).then(ok);
        }
        if (op === "delete") {
          escritas.push({ tipo: "delete", tabela, dados: inc, filtros: [...filtros] });
          const alvo = casa();
          tabelas[tabela] = (tabelas[tabela] ?? []).filter((l) => !alvo.includes(l));
          return Promise.resolve({ data: null, error: null }).then(ok);
        }
        return Promise.resolve({ data: casa(), error: null }).then(ok);
      },
    };
    return api;
  };
  return { client: { from, rpc } as never, escritas };
}

const membros = (...ids: string[]) => ids.map((user_id) => ({ organization_id: ORG, user_id, revoked_at: null }));

beforeEach(() => vi.clearAllMocks());

describe("setPipelineAccess", () => {
  it("inclui quem falta, tira quem sobra, filtra por organização e audita antes/depois", async () => {
    const db = banco({
      crm_pipelines: [{ id: FUNIL, organization_id: ORG }],
      user_organizations: membros(U1, U2, U3),
      user_pipeline_access: [{ organization_id: ORG, pipeline_id: FUNIL, user_id: U1 }],
    });
    const r = await setPipelineAccess(db.client, ctx, FUNIL, [U2, U3, U2]);
    expect(r).toEqual({ ids: [U2, U3], added: 2, removed: 1 });
    // ATOMICIDADE: a troca é UMA chamada à função (uma transação), nunca um insert e um delete soltos.
    expect(db.escritas.map((e) => e.tipo)).toEqual(["rpc"]);
    expect(db.escritas[0]!.dados).toMatchObject({
      p_organization_id: ORG,
      p_modo: "funil_pessoas",
      p_fixa: FUNIL,
      p_granted_by: ATOR,
    });
    expect(vi.mocked(audit)).toHaveBeenCalledWith(
      expect.objectContaining({ action: "pipeline.access_changed", metadata: { added_ids: [U2, U3], removed_ids: [U1] } }),
    );
  });

  it("pessoa fora da equipe → 422 e NENHUMA escrita", async () => {
    const db = banco({
      crm_pipelines: [{ id: FUNIL, organization_id: ORG }],
      user_organizations: membros(U1),
      user_pipeline_access: [],
    });
    await expect(setPipelineAccess(db.client, ctx, FUNIL, [U1, FORA])).rejects.toMatchObject({ status: 422 });
    expect(db.escritas).toHaveLength(0);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });

  it("funil de outra organização → 404 e nenhuma escrita", async () => {
    const db = banco({ crm_pipelines: [{ id: FUNIL, organization_id: "outra" }], user_organizations: membros(U1) });
    await expect(setPipelineAccess(db.client, ctx, FUNIL, [U1])).rejects.toMatchObject({ status: 404 });
    expect(db.escritas).toHaveLength(0);
  });

  it("lista igual à atual: nada escrito, nada auditado", async () => {
    const db = banco({
      crm_pipelines: [{ id: FUNIL, organization_id: ORG }],
      user_organizations: membros(U1),
      user_pipeline_access: [{ organization_id: ORG, pipeline_id: FUNIL, user_id: U1 }],
    });
    expect(await setPipelineAccess(db.client, ctx, FUNIL, [U1])).toEqual({ ids: [U1], added: 0, removed: 0 });
    expect(db.escritas.map((e) => e.tipo)).toEqual(["rpc"]);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });

  it("a função falha: 500, sem insert/delete soltos e sem auditoria (tudo ou nada)", async () => {
    const db = banco(
      {
        crm_pipelines: [{ id: FUNIL, organization_id: ORG }],
        user_organizations: membros(U1, U2),
        user_pipeline_access: [{ organization_id: ORG, pipeline_id: FUNIL, user_id: U1 }],
      },
      { erroNaFuncao: true },
    );
    await expect(setPipelineAccess(db.client, ctx, FUNIL, [U2])).rejects.toMatchObject({ status: 500 });
    expect(db.escritas.map((e) => e.tipo)).toEqual(["rpc"]);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });
});

describe("setManagerUnits", () => {
  it("unidade que não é desta organização → 422 e nenhuma escrita", async () => {
    const db = banco({
      user_organizations: membros(U1),
      organization_units: [{ id: FORA, organization_id: "outra" }],
      manager_units: [],
    });
    await expect(setManagerUnits(db.client, ctx, U1, [FORA])).rejects.toMatchObject({ status: 422 });
    expect(db.escritas).toHaveLength(0);
  });

  it("grava a unidade e audita com a ação da equipe", async () => {
    const UN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const db = banco({
      user_organizations: membros(U1),
      organization_units: [{ id: UN, organization_id: ORG }],
      manager_units: [],
    });
    expect((await setManagerUnits(db.client, ctx, U1, [UN])).added).toBe(1);
    expect(vi.mocked(audit)).toHaveBeenCalledWith(expect.objectContaining({ action: "team.units_changed", resourceId: U1 }));
  });
});
