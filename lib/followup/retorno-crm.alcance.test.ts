/**
 * `listaRetornosNoCrm` aplica o ALCANCE de quem pergunta NA CONSULTA (#67, T3.6, T4). O retorno não tem FK para a conversa
 * (ela vai em `payload.conversation_id`), então o filtro é: as conversas do contato que o ator alcança (lidas já filtradas) e
 * "retorno sem conversa OU numa destas". A lista e o `limit` saem da consulta; nada é filtrado em memória.
 */
import { describe, expect, it } from "vitest";

import { listaRetornosNoCrm } from "./retorno-crm";

const ORG = "22222222-2222-4222-8222-222222222222";
const CONTATO = "c0000000-0000-4000-8000-000000000001";
const CONV_1 = "a1000000-0000-4000-8000-000000000001";
const CONV_2 = "a1000000-0000-4000-8000-000000000002";
const FILTRO = "department_id.is.null,department_id.in.(aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa)";

interface Consulta {
  tabela: string;
  chamadas: Array<[string, unknown[]]>;
}

function supabaseFalso(o: { conversas?: Array<{ id: string }>; erroNasConversas?: boolean; retornos?: unknown[] } = {}) {
  const consultas: Consulta[] = [];
  return {
    consultas,
    supabase: {
      from(tabela: string) {
        const c: Consulta = { tabela, chamadas: [] };
        consultas.push(c);
        const q: Record<string, unknown> = {};
        for (const m of ["select", "eq", "in", "or", "order", "limit", "is"]) {
          q[m] = (...args: unknown[]) => {
            c.chamadas.push([m, args]);
            return q;
          };
        }
        q.maybeSingle = async () => ({ data: tabela === "contacts" ? { id: CONTATO } : null, error: null });
        q.then = (resolve: (v: unknown) => void) => {
          if (tabela === "conversations") {
            return resolve(o.erroNasConversas ? { data: null, error: { message: "detalhe interno do banco" } } : { data: o.conversas ?? [], error: null });
          }
          if (tabela === "cron_jobs") return resolve({ data: o.retornos ?? [], error: null });
          return resolve({ data: [], error: null });
        };
        return q;
      },
    } as never,
  };
}

const deps = (supabase: never) => ({ admin: supabase, orgId: ORG, actor: { type: "ai_agent", id: "r1" } as never });
const doTabela = (consultas: Consulta[], t: string) => consultas.filter((c) => c.tabela === t);
const ors = (c: Consulta) => c.chamadas.filter(([m]) => m === "or").map(([, a]) => a[0]);

describe("listaRetornosNoCrm: o alcance", () => {
  it("lê as conversas DO CONTATO no alcance (já filtradas pelo `.or()`) e filtra os retornos por `sem conversa OU nessas`", async () => {
    const { consultas, supabase } = supabaseFalso({ conversas: [{ id: CONV_1 }, { id: CONV_2 }] });
    await listaRetornosNoCrm(deps(supabase), { contactId: CONTATO }, { limite: 20, filtroDeAlcance: FILTRO });
    const [conversas] = doTabela(consultas, "conversations") as [Consulta];
    expect(conversas.chamadas).toContainEqual(["eq", ["contact_id", CONTATO]]);
    expect(conversas.chamadas).toContainEqual(["eq", ["organization_id", ORG]]);
    expect(ors(conversas)).toEqual([FILTRO]);
    const [retornos] = doTabela(consultas, "cron_jobs") as [Consulta];
    expect(ors(retornos)).toEqual([`payload->>conversation_id.is.null,payload->>conversation_id.in.(${CONV_1},${CONV_2})`]);
    // Os filtros de sempre continuam: só retorno de follow-up, do contato, na organização, e o limite vale na MESMA consulta.
    expect(retornos.chamadas).toContainEqual(["eq", ["job_kind", "followup_turn"]]);
    expect(retornos.chamadas).toContainEqual(["eq", ["contact_id", CONTATO]]);
    expect(retornos.chamadas).toContainEqual(["limit", [20]]);
  });

  it("contato SEM conversa no alcance: só os retornos sem conversa (nunca a lista inteira)", async () => {
    const { consultas, supabase } = supabaseFalso({ conversas: [] });
    await listaRetornosNoCrm(deps(supabase), { contactId: CONTATO }, { limite: 20, filtroDeAlcance: FILTRO });
    expect(ors(doTabela(consultas, "cron_jobs")[0]!)).toEqual(["payload->>conversation_id.is.null"]);
  });

  it("FALHA FECHADA: se as conversas do contato não puderam ser lidas, a lista SOBE o erro, sem devolver retornos", async () => {
    const { supabase } = supabaseFalso({ erroNasConversas: true, retornos: [{ id: "r1" }] });
    await expect(listaRetornosNoCrm(deps(supabase), { contactId: CONTATO }, { filtroDeAlcance: FILTRO })).rejects.toThrow(/alcance_query_failed/);
  });

  it("sem filtro (`null`, ausente, ou o caminho da sessão): NÃO lê conversas e a consulta é a de sempre, sem `.or()`", async () => {
    for (const opts of [{}, { filtroDeAlcance: null }]) {
      const { consultas, supabase } = supabaseFalso();
      await listaRetornosNoCrm(deps(supabase), { contactId: CONTATO }, opts);
      expect(doTabela(consultas, "conversations")).toHaveLength(0);
      expect(ors(doTabela(consultas, "cron_jobs")[0]!)).toEqual([]);
    }
  });

  it("só uuids entram na string do filtro: um id que não é uuid é descartado, não interpolado", async () => {
    const { consultas, supabase } = supabaseFalso({ conversas: [{ id: CONV_1 }, { id: "x),(id.eq.1" }] });
    await listaRetornosNoCrm(deps(supabase), { contactId: CONTATO }, { filtroDeAlcance: FILTRO });
    expect(ors(doTabela(consultas, "cron_jobs")[0]!)).toEqual([`payload->>conversation_id.is.null,payload->>conversation_id.in.(${CONV_1})`]);
  });
});
