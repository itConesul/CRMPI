import { beforeEach, describe, expect, it, vi } from "vitest";

/** Quem aparece na tela de entrada (migration 0288): só o escolhido, só o ativo, só nome e logo, e nunca derruba o login. */
const respostas = vi.hoisted(() => ({
  marca: { data: null as unknown, error: null as unknown },
  orgs: { data: [] as unknown, error: null as unknown },
  filtros: [] as unknown[][],
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      const q = {
        select: () => q,
        in: (...a: unknown[]) => (respostas.filtros.push(["in", ...a]), q),
        eq: (...a: unknown[]) => (respostas.filtros.push(["eq", ...a]), q),
        maybeSingle: async () => respostas.marca,
        then: (ok: (v: unknown) => unknown) => Promise.resolve(tabela === "organizations" ? respostas.orgs : respostas.marca).then(ok),
      };
      return q;
    },
  }),
}));

const org = (id: string, extra: Record<string, unknown> = {}) => ({ id, display_name: `Unidade ${id}`, settings: extra });
const ler = async () => (await import("@/lib/branding/fachada")).unidadesDaFachada();

describe("unidadesDaFachada", () => {
  beforeEach(() => {
    vi.resetModules();
    respostas.filtros.length = 0;
    respostas.marca = { data: { unidades_na_fachada: ["b", "a"] }, error: null };
    respostas.orgs = { data: [org("a"), org("b")], error: null };
  });

  it("de fábrica (nenhuma escolhida), nem consulta as organizações", async () => {
    respostas.marca = { data: { unidades_na_fachada: [] }, error: null };
    expect(await ler()).toEqual([]);
    expect(respostas.filtros.some(([op]) => op === "in")).toBe(false);
  });

  it("mostra só as escolhidas e ativas, na ordem da escolha, e só nome e logo", async () => {
    const unidades = await ler();
    expect(unidades.map((u) => u.id)).toEqual(["b", "a"]);
    expect(respostas.filtros).toContainEqual(["in", "id", ["b", "a"]]);
    expect(respostas.filtros).toContainEqual(["eq", "status", "active"]);
    expect(Object.keys(unidades[0]!).sort()).toEqual(["id", "logoUrl", "nome"]);
  });

  it("banco sem a coluna ou fora do ar: tela de entrada de sempre, sem lançar", async () => {
    respostas.marca = { data: null, error: { message: "column does not exist" } };
    expect(await ler()).toEqual([]);
    respostas.marca = { data: { unidades_na_fachada: ["a"] }, error: null };
    respostas.orgs = { data: null, error: { message: "fora do ar" } };
    expect(await ler()).toEqual([]);
  });
});
