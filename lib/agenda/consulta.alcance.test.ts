/**
 * `listaAgendamentos` aplica o ALCANCE de quem pergunta em DUAS consultas, cada uma já filtrada (#67, T3.6, T4), porque o
 * PostgREST não deixa misturar coluna da linha e coluna da conversa embutida num mesmo `or`, e `!inner` sozinho descartaria o
 * compromisso criado à mão (sem conversa), que o token restrito DEVE ver (Q-5). Sem banco: um construtor que registra as
 * chamadas e responde conforme a consulta.
 */
import { describe, expect, it } from "vitest";

import { listaAgendamentos } from "./consulta";

const ORG = "22222222-2222-4222-8222-222222222222";
const FILTRO = "department_id.is.null,department_id.in.(aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa)";
const linha = (id: string, starts_at: string) => ({
  id,
  title: `Compromisso ${id}`,
  starts_at,
  ends_at: starts_at,
  time_zone: "America/Sao_Paulo",
  status: "confirmed",
  revision: 1,
  meeting_state: null,
  meeting_url: null,
  owner_user_id: null,
  contact_id: null,
  contacts: null,
});

interface Consulta {
  chamadas: Array<[string, unknown[]]>;
}

function supabaseFalso(opcoes: { semConversa?: unknown[]; daConversa?: unknown[]; todas?: unknown[]; erroEm?: "semConversa" | "daConversa" }) {
  const consultas: Consulta[] = [];
  return {
    consultas,
    supabase: {
      from(tabela: string) {
        if (tabela !== "calendar_appointments") throw new Error(`tabela inesperada: ${tabela}`);
        const c: Consulta = { chamadas: [] };
        consultas.push(c);
        const q: Record<string, unknown> = {};
        for (const m of ["select", "eq", "in", "is", "gte", "lt", "or", "order", "limit"]) {
          q[m] = (...args: unknown[]) => {
            c.chamadas.push([m, args]);
            return q;
          };
        }
        q.then = (resolve: (v: unknown) => void) => {
          const semConversa = c.chamadas.some(([m, a]) => m === "is" && a[0] === "conversation_id");
          const daConversa = c.chamadas.some(([m]) => m === "or");
          const qual = semConversa ? "semConversa" : daConversa ? "daConversa" : "todas";
          if (opcoes.erroEm === qual) return resolve({ data: null, error: { message: "detalhe interno do banco" } });
          resolve({ data: (opcoes as Record<string, unknown[] | undefined>)[qual] ?? [], error: null });
        };
        return q;
      },
    } as never,
  };
}

const base = { contactId: "c0000000-0000-4000-8000-000000000001", limite: 3, de: "2026-12-01T00:00:00Z", ate: "2026-12-31T00:00:00Z" };
const idsDe = (r: Awaited<ReturnType<typeof listaAgendamentos>>) => (r.ok ? r.agendamentos.map((a) => a.id) : []);
const metodos = (c: Consulta, m: string) => c.chamadas.filter(([n]) => n === m).map(([, a]) => a);

describe("listaAgendamentos: o alcance em duas consultas", () => {
  it("emite DUAS consultas disjuntas: as SEM conversa, e as de conversa `!inner` filtradas pelo alcance", async () => {
    const { consultas, supabase } = supabaseFalso({});
    await listaAgendamentos(supabase, ORG, { ...base, filtroDeAlcance: FILTRO });
    expect(consultas).toHaveLength(2);
    const [semConversa, daConversa] = consultas as [Consulta, Consulta];
    expect(metodos(semConversa, "is")).toContainEqual(["conversation_id", null]);
    expect(metodos(semConversa, "or")).toEqual([]);
    expect(String(metodos(semConversa, "select")[0]![0])).not.toContain("!inner");
    expect(String(metodos(daConversa, "select")[0]![0])).toContain("conversations:conversation_id!inner(");
    expect(metodos(daConversa, "or")).toEqual([[FILTRO, { referencedTable: "conversations" }]]);
    expect(metodos(daConversa, "is")).toEqual([]);
  });

  it("os MESMOS recortes valem nas duas (organização, contato, período, limite): nenhuma delas varre a agenda inteira", async () => {
    const { consultas, supabase } = supabaseFalso({});
    await listaAgendamentos(supabase, ORG, { ...base, filtroDeAlcance: FILTRO });
    for (const c of consultas) {
      expect(metodos(c, "eq")).toContainEqual(["organization_id", ORG]);
      expect(metodos(c, "eq")).toContainEqual(["contact_id", base.contactId]);
      expect(metodos(c, "gte")).toContainEqual(["starts_at", base.de]);
      expect(metodos(c, "lt")).toContainEqual(["starts_at", base.ate]);
      expect(metodos(c, "limit")).toEqual([[3]]);
    }
  });

  it("mescla na ordem do `starts_at` e corta no limite: o top-N da UNIÃO, sem página curta", async () => {
    const { supabase } = supabaseFalso({
      semConversa: [linha("a1", "2026-12-01T10:00:00Z"), linha("a4", "2026-12-04T10:00:00Z")],
      daConversa: [linha("b2", "2026-12-02T10:00:00Z"), linha("b3", "2026-12-03T10:00:00Z"), linha("b5", "2026-12-05T10:00:00Z")],
    });
    const r = await listaAgendamentos(supabase, ORG, { ...base, filtroDeAlcance: FILTRO });
    expect(idsDe(r)).toEqual(["a1", "b2", "b3"]);
  });

  it("quando só UMA das consultas tem linhas, a página sai cheia dela (a outra não 'rouba' vaga nem a deixa curta)", async () => {
    const so = supabaseFalso({ daConversa: [linha("b1", "2026-12-01T10:00:00Z"), linha("b2", "2026-12-02T10:00:00Z"), linha("b3", "2026-12-03T10:00:00Z")] });
    expect(idsDe(await listaAgendamentos(so.supabase, ORG, { ...base, filtroDeAlcance: FILTRO }))).toEqual(["b1", "b2", "b3"]);
    const manual = supabaseFalso({ semConversa: [linha("m1", "2026-12-01T10:00:00Z")] });
    expect(idsDe(await listaAgendamentos(manual.supabase, ORG, { ...base, filtroDeAlcance: FILTRO }))).toEqual(["m1"]);
  });

  it("empate no horário: desempata pelo id, para a ordem ser estável entre chamadas", async () => {
    const { supabase } = supabaseFalso({
      semConversa: [linha("z", "2026-12-01T10:00:00Z")],
      daConversa: [linha("a", "2026-12-01T10:00:00Z")],
    });
    expect(idsDe(await listaAgendamentos(supabase, ORG, { ...base, filtroDeAlcance: FILTRO }))).toEqual(["a", "z"]);
  });

  it("o BANCO também desempata pelo id: com horários iguais na borda do limite, o corte não é arbitrário", async () => {
    const { supabase, consultas } = supabaseFalso({});
    await listaAgendamentos(supabase, "org-1", { ...base, filtroDeAlcance: "department_id.is.null" });
    expect(consultas).toHaveLength(2);
    for (const c of consultas) {
      expect(metodos(c, "order").map((a) => a[0])).toEqual(["starts_at", "id"]);
    }
  });

  it("FALHA FECHADA: erro em QUALQUER das duas consultas responde `erro_interno`, sem devolver a metade que veio", async () => {
    for (const erroEm of ["semConversa", "daConversa"] as const) {
      const { supabase } = supabaseFalso({
        erroEm,
        semConversa: [linha("a1", "2026-12-01T10:00:00Z")],
        daConversa: [linha("b2", "2026-12-02T10:00:00Z")],
      });
      const r = await listaAgendamentos(supabase, ORG, { ...base, filtroDeAlcance: FILTRO });
      expect(r.ok, erroEm).toBe(false);
      if (!r.ok) {
        expect(r.codigo).toBe("erro_interno");
        expect(r.motivoParaCliente).not.toContain("detalhe interno");
      }
    }
  });

  it("sem filtro (`null`, ausente, ou o caminho da sessão): UMA consulta, a de sempre, sem `!inner` nem `is(conversation_id)`", async () => {
    for (const filtroDeAlcance of [undefined, null]) {
      const { consultas, supabase } = supabaseFalso({ todas: [linha("x1", "2026-12-01T10:00:00Z")] });
      const r = await listaAgendamentos(supabase, ORG, { ...base, filtroDeAlcance });
      expect(consultas).toHaveLength(1);
      expect(String(metodos(consultas[0]!, "select")[0]![0])).not.toContain("!inner");
      expect(metodos(consultas[0]!, "is")).toEqual([]);
      expect(metodos(consultas[0]!, "or")).toEqual([]);
      expect(idsDe(r)).toEqual(["x1"]);
    }
  });
});
