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
        order: (...a: unknown[]) => (respostas.filtros.push(["order", ...a]), q),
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

  it("mostra só as escolhidas e ativas, da mais antiga para a mais nova, e só nome e logo", async () => {
    const unidades = await ler();
    expect(unidades.map((u) => u.id)).toEqual(["a", "b"]);
    expect(respostas.filtros).toContainEqual(["order", "created_at", { ascending: true }]);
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

describe("composicaoDaFachada: os nomes embaixo do título", () => {
  const u = (nome: string) => ({ id: nome, nome, logoUrl: null });
  it("uma unidade leva o cone; duas não repetem a Cone Sul", async () => {
    const { composicaoDaFachada } = await import("@/lib/branding/fachada");
    const marca = { nome: "CRM Law", logoUrl: null };
    expect(composicaoDaFachada(marca, [u("Escritório B")]).nomes).toEqual(["Cone Sul", "Escritório B"]);
    expect(composicaoDaFachada(marca, [u("Cone Sul"), u("Escritório B")]).nomes).toEqual(["Cone Sul", "Escritório B"]);
  });
});
