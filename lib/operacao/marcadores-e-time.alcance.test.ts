/**
 * `listarMarcadores` conta só as conversas do ALCANCE de quem pergunta, NA CONSULTA (#67, T3.6, T4): um marcador que só existe
 * em conversa de outro setor não aparece (nem o nome dele vaza). Os marcadores OFICIAIS da organização continuam listados, com
 * zero: são o vocabulário da empresa, não de um setor.
 */
import { describe, expect, it } from "vitest";

import { listarMarcadores } from "./marcadores-e-time";

const ORG = "22222222-2222-4222-8222-222222222222";
const FILTRO = "department_id.is.null,department_id.in.(aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa)";

function supabaseFalso(conversas: Array<{ tags: string[] }>, oficiais: string[] = []) {
  const chamadas: Array<[string, unknown[]]> = [];
  return {
    chamadas,
    supabase: {
      from(tabela: string) {
        if (tabela === "organizations") {
          return {
            select: () => ({
              eq: () => ({ maybeSingle: async () => ({ data: { settings: { canonical_conversation_tags: oficiais } }, error: null }) }),
            }),
          };
        }
        const q: Record<string, unknown> = {};
        for (const m of ["select", "eq", "or", "limit"]) {
          q[m] = (...args: unknown[]) => {
            chamadas.push([m, args]);
            return q;
          };
        }
        q.then = (resolve: (v: unknown) => void) => resolve({ data: conversas, error: null });
        return q;
      },
    } as never,
  };
}

const deps = (supabase: never) => ({ supabase, organizationId: ORG, actor: { type: "ai_agent", id: "r1" } as never, requestId: "req" });
const ors = (c: Array<[string, unknown[]]>) => c.filter(([m]) => m === "or").map(([, a]) => a[0]);

describe("listarMarcadores: o alcance", () => {
  it("com filtro: o `.or()` do alcance vai NA consulta das conversas, e o teto de leitura continua", async () => {
    const { chamadas, supabase } = supabaseFalso([{ tags: ["vip"] }]);
    await listarMarcadores(deps(supabase), { limite: 10, filtroDeAlcance: FILTRO });
    expect(ors(chamadas)).toEqual([FILTRO]);
    expect(chamadas).toContainEqual(["eq", ["organization_id", ORG]]);
    expect(chamadas).toContainEqual(["limit", [2000]]);
  });

  it("a contagem sai só do que a consulta devolve: nada é descontado em memória", async () => {
    const { supabase } = supabaseFalso([{ tags: ["vip", "urgente"] }, { tags: ["vip"] }]);
    const r = await listarMarcadores(deps(supabase), { filtroDeAlcance: FILTRO });
    expect(r).toEqual([
      { marcador: "vip", conversas: 2, oficial: false },
      { marcador: "urgente", conversas: 1, oficial: false },
    ]);
  });

  it("os marcadores OFICIAIS seguem listados, com zero quando o alcance não tem conversa deles", async () => {
    const { supabase } = supabaseFalso([], ["vip"]);
    expect(await listarMarcadores(deps(supabase), { filtroDeAlcance: FILTRO })).toEqual([{ marcador: "vip", conversas: 0, oficial: true }]);
  });

  it("sem filtro (`null`, ausente, ou o caminho de hoje): a consulta é a de sempre, sem `.or()`", async () => {
    for (const opts of [{}, { filtroDeAlcance: null }]) {
      const { chamadas, supabase } = supabaseFalso([{ tags: ["vip"] }]);
      await listarMarcadores(deps(supabase), opts);
      expect(ors(chamadas), JSON.stringify(opts)).toEqual([]);
    }
  });
});
