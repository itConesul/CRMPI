/**
 * `listarChamados` aplica o ALCANCE sobre a CONVERSA do caso, NA CONSULTA (#67, T3.6, T4): a lista, o `limit` e o total de
 * abertos saem da consulta já filtrada. A sintaxe (`!inner` + `conversations.or`) foi provada contra um PostgREST real; aqui
 * se prova que o código a emite, nas duas consultas, e que o caminho da sessão (RLS) não muda.
 */
import { describe, expect, it } from "vitest";

import { listarChamados } from "./chamados";

const ORG = "22222222-2222-4222-8222-222222222222";
const FILTRO = "department_id.is.null,department_id.in.(aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa)";

interface Consulta {
  tabela: string;
  chamadas: Array<[string, unknown[]]>;
}

function supabaseFalso() {
  const consultas: Consulta[] = [];
  return {
    consultas,
    supabase: {
      from(tabela: string) {
        const c: Consulta = { tabela, chamadas: [] };
        consultas.push(c);
        const q: Record<string, unknown> = {};
        for (const m of ["select", "eq", "in", "or", "order", "limit"]) {
          q[m] = (...args: unknown[]) => {
            c.chamadas.push([m, args]);
            return q;
          };
        }
        q.then = (resolve: (v: unknown) => void) => resolve({ data: [], count: 0, error: null });
        return q;
      },
    } as never,
  };
}

const selecao = (c: Consulta) => String(c.chamadas.find(([m]) => m === "select")![1][0]);
const ors = (c: Consulta) => c.chamadas.filter(([m]) => m === "or").map(([, a]) => a);

describe("listarChamados: o alcance", () => {
  it("com filtro: a LISTA e o TOTAL usam a conversa `!inner` e o `.or()` escopado na conversa", async () => {
    const { consultas, supabase } = supabaseFalso();
    await listarChamados(supabase, ORG, { estado: "abertos", limite: 20, filtroDeAlcance: FILTRO });
    expect(consultas).toHaveLength(2);
    for (const c of consultas) {
      expect(c.tabela).toBe("agent_cases");
      expect(selecao(c)).toContain("conversations:conversation_id!inner(");
      expect(ors(c)).toEqual([[FILTRO, { referencedTable: "conversations" }]]);
    }
  });

  it("o total de abertos conta o MESMO alcance (um número que inclui o que o token não vê vaza que existe)", async () => {
    const { consultas, supabase } = supabaseFalso();
    await listarChamados(supabase, ORG, { estado: "fechados", filtroDeAlcance: FILTRO });
    const total = consultas[1]!;
    expect(total.chamadas.find(([m]) => m === "select")![1][1]).toEqual({ count: "exact", head: true });
    expect(ors(total)).toHaveLength(1);
  });

  it("sem filtro (`null`, ausente, ou o caminho da sessão pela RLS): a consulta é a de sempre, sem `!inner` nem `.or()`", async () => {
    for (const opts of [{ estado: "abertos" as const }, { estado: "abertos" as const, filtroDeAlcance: null }]) {
      const { consultas, supabase } = supabaseFalso();
      await listarChamados(supabase, ORG, opts);
      for (const c of consultas) {
        expect(selecao(c)).not.toContain("!inner");
        expect(ors(c)).toEqual([]);
      }
    }
  });
});
