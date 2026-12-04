/**
 * `listConversationsHandler` aplica o ALCANCE de quem pergunta NA CONSULTA (#67, T3.6, T3). É o que impede a página curta e
 * a contagem vazada: o `limit` e o cursor contam só o que o ator enxerga. Sem banco: um construtor de consulta falso que
 * registra cada chamada, na ordem.
 */
import { describe, expect, it } from "vitest";

import type { HandlerCtx } from "@/lib/api/handlers/types";

import { listConversationsHandler } from "./_handler";

const ORG = "22222222-2222-4222-8222-222222222222";
const FILTRO = "department_id.is.null,department_id.in.(aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa)";

function consultaFalsa(linhas: Array<Record<string, unknown>> = []) {
  const chamadas: Array<[string, unknown[]]> = [];
  const q: Record<string, unknown> = {};
  for (const metodo of [
    "select",
    "eq",
    "in",
    "not",
    "contains",
    "ilike",
    "is",
    "gt",
    "lt",
    "or",
    "order",
    "limit",
  ]) {
    q[metodo] = (...args: unknown[]) => {
      chamadas.push([metodo, args]);
      return q;
    };
  }
  q.then = (resolve: (v: unknown) => void) => resolve({ data: linhas, error: null });
  return { supabase: { from: () => q } as never, chamadas };
}

const ctx = { organization_id: ORG, actor: { type: "user", id: "u1" }, requestId: "r1" } as unknown as HandlerCtx;
const consulta = { limit: 10 } as never;
const ors = (c: Array<[string, unknown[]]>) => c.filter(([m]) => m === "or").map(([, a]) => a[0]);

describe("listConversationsHandler: o alcance entra na consulta", () => {
  it("com `filtroDeAlcance`, o `.or()` do alcance vai na consulta, na organização do contexto", async () => {
    const { supabase, chamadas } = consultaFalsa();
    await listConversationsHandler(supabase, ctx, consulta, { filtroDeAlcance: FILTRO });
    expect(ors(chamadas)).toEqual([FILTRO]);
    expect(chamadas).toContainEqual(["eq", ["organization_id", ORG]]);
  });

  it("o alcance e o `limit` estão na MESMA consulta: a página é cortada depois do filtro, nunca antes (sem página curta)", async () => {
    const { supabase, chamadas } = consultaFalsa([{ id: "c1" }, { id: "c2" }]);
    const r = await listConversationsHandler(supabase, ctx, consulta, { filtroDeAlcance: FILTRO });
    expect(chamadas.find(([m]) => m === "limit")?.[1]).toEqual([11]);
    expect(ors(chamadas)).toEqual([FILTRO]);
    // Nada é filtrado em memória: o que a consulta devolve é o que sai.
    expect(r.conversations.map((c) => c.id)).toEqual(["c1", "c2"]);
  });

  it("sem filtro (`null`, ausente ou o caminho da sessão), NADA é acrescentado: o REST segue pela RLS", async () => {
    for (const opcoes of [undefined, {}, { filtroDeAlcance: null }]) {
      const { supabase, chamadas } = consultaFalsa();
      await listConversationsHandler(supabase, ctx, consulta, opcoes);
      expect(ors(chamadas), JSON.stringify(opcoes)).toEqual([]);
    }
  });

  it("o `.or()` da BUSCA ou do cursor soma com o do alcance (dois `.or()` = E), e o do alcance continua lá", async () => {
    const { supabase, chamadas } = consultaFalsa();
    const cursor = Buffer.from(JSON.stringify({ sort: "2026-12-01T00:00:00Z", id: "x" }), "utf8").toString("base64url");
    await listConversationsHandler(supabase, ctx, { limit: 10, cursor } as never, { filtroDeAlcance: FILTRO });
    const filtros = ors(chamadas);
    expect(filtros).toContain(FILTRO);
    expect(filtros.length).toBeGreaterThan(1);
  });
});
