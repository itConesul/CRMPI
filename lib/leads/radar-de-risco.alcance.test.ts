/**
 * O RADAR DE RISCO respeita o alcance do token (#67, T3.6, T4). O lead é da dimensão SEM setor e o ator o vê como hoje; o que
 * muda é o que vem DE conversa: (1) o ponteiro `conversation_id` e o `assignee_kind` saem só de conversa do alcance, filtrado NA
 * consulta; (2) a demanda sem próximo passo só aparece se TODAS as conversas ligadas a ela estão no alcance (Q-3 da T4b), e a
 * demanda sem conversa segue como hoje. Falha de leitura SOBE: nunca vira "sem conversa ligada".
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

let protecao = new Map<string, Record<string, unknown>>();
vi.mock("@/lib/agenda/protecao-followup", () => ({ protecaoAgendaSupabase: async () => protecao }));

import { carregaRadarDeRisco } from "./radar-de-risco";

const ORG = "22222222-2222-4222-8222-222222222222";
const FILTRO = "department_id.is.null,department_id.in.(aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa)";
const CONTATO = "c0000000-0000-4000-8000-000000000001";
const CONV_NO_ALCANCE = "a1000000-0000-4000-8000-000000000001";
const CONV_FORA = "a1000000-0000-4000-8000-000000000002";

interface Consulta {
  tabela: string;
  chamadas: Array<[string, unknown[]]>;
}

let conversasDoContato: Array<{ id: string; contact_id: string; assignee_kind: string | null }> = [];
let demandas: Array<Record<string, unknown>> = [];
let ligacoes: Array<{ demanda_id: string; conversation_id: string }> = [];
let conversasNoAlcance: string[] = [];
let erroEm: "demanda_conversas" | "conversations_alcance" | "calendar_appointments" | null = null;
let retornos: Array<{ contact_id: string; next_run_at: string; payload: Record<string, unknown> | null }> = [];
let compromissos: Array<{ id: string; conversation_id: string | null }> = [];
let consultas: Consulta[] = [];

const demanda = (id: string) => ({ id, lead_id: null, contact_id: CONTATO, aberta_em: "2026-12-01T00:00:00Z", origem: "agente", contacts: { display_name: "Ana" } });

function supabaseFalso() {
  return {
    from(tabela: string) {
      const c: Consulta = { tabela, chamadas: [] };
      consultas.push(c);
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "is", "or", "gt", "order", "limit"]) {
        q[m] = (...args: unknown[]) => {
          c.chamadas.push([m, args]);
          return q;
        };
      }
      q.then = (resolve: (v: unknown) => void) => {
        const emIds = c.chamadas.find(([m, a]) => m === "in" && (a[0] === "id" || a[0] === "demanda_id"));
        const ids = (emIds?.[1][1] as string[] | undefined) ?? [];
        if (tabela === "crm_leads") {
          return resolve({
            data: [{ id: "lead-1", title: "Negócio", contact_id: CONTATO, owner_user_id: null, owner_kind: null, owner_agent_id: null, stage_id: null, last_activity_at: "2020-01-01T00:00:00Z", created_at: "2020-01-01T00:00:00Z", pipeline_id: "p1" }],
            error: null,
          });
        }
        if (tabela === "contacts") return resolve({ data: [{ id: CONTATO, name: "Ana", display_name: "Ana" }], error: null });
        if (tabela === "demandas") return resolve({ data: demandas, error: null });
        if (tabela === "demanda_conversas") {
          if (erroEm === "demanda_conversas") return resolve({ data: null, error: { message: "detalhe interno do banco" } });
          return resolve({ data: ligacoes.filter((l) => ids.includes(l.demanda_id)), error: null });
        }
        if (tabela === "conversations") {
          if (emIds) {
            if (erroEm === "conversations_alcance") return resolve({ data: null, error: { message: "detalhe interno do banco" } });
            return resolve({ data: ids.filter((i) => conversasNoAlcance.includes(i)).map((id) => ({ id })), error: null });
          }
          return resolve({ data: conversasDoContato, error: null });
        }
        if (tabela === "cron_jobs") return resolve({ data: retornos, error: null });
        if (tabela === "calendar_appointments") {
          if (erroEm === "calendar_appointments") return resolve({ data: null, error: { message: "detalhe interno do banco" } });
          return resolve({ data: compromissos.filter((a) => ids.includes(a.id)), error: null });
        }
        return resolve({ data: [], error: null });
      };
      return q;
    },
  } as never;
}

const radar = (filtroDeAlcance?: string | null) => carregaRadarDeRisco(supabaseFalso(), { organizationId: ORG, now: new Date("2026-12-04T12:00:00Z"), filtroDeAlcance });
const daTabela = (t: string) => consultas.filter((c) => c.tabela === t);
const ors = (c: Consulta) => c.chamadas.filter(([m]) => m === "or").map(([, a]) => a[0]);

beforeEach(() => {
  conversasDoContato = [];
  demandas = [];
  ligacoes = [];
  conversasNoAlcance = [];
  erroEm = null;
  consultas = [];
  protecao = new Map();
  retornos = [];
  compromissos = [];
});

describe("radar de risco: o ponteiro de conversa", () => {
  it("com filtro: a consulta das conversas do contato leva o `.or()` do alcance (filtrado NA consulta)", async () => {
    conversasDoContato = [{ id: CONV_NO_ALCANCE, contact_id: CONTATO, assignee_kind: "user" }];
    const r = await radar(FILTRO);
    expect(ors(daTabela("conversations")[0]!)).toEqual([FILTRO]);
    expect(r.items[0]).toMatchObject({ id: "lead-1", conversation_id: CONV_NO_ALCANCE, assignee_kind: "user" });
  });

  it("o LEAD continua aparecendo mesmo quando nenhuma conversa dele está no alcance: só o ponteiro some", async () => {
    conversasDoContato = [];
    const r = await radar(FILTRO);
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ id: "lead-1", conversation_id: null, assignee_kind: null });
  });

  it("sem filtro (`null`, ausente): a consulta das conversas é a de sempre, sem `.or()`", async () => {
    for (const f of [undefined, null]) {
      consultas = [];
      conversasDoContato = [{ id: CONV_FORA, contact_id: CONTATO, assignee_kind: null }];
      const r = await radar(f);
      expect(ors(daTabela("conversations")[0]!), String(f)).toEqual([]);
      expect(r.items[0]!.conversation_id).toBe(CONV_FORA);
    }
  });
});

describe("radar de risco: a demanda sem próximo passo (Q-3: TODAS as conversas ligadas)", () => {
  it("sem conversa ligada: como hoje, aparece", async () => {
    demandas = [demanda("d-sem")];
    const r = await radar(FILTRO);
    expect(r.sem_proximo_passo.map((d) => d.id)).toEqual(["d-sem"]);
  });

  it("todas as conversas ligadas no alcance: aparece; UMA fora do alcance: some; só fora: some", async () => {
    demandas = [demanda("d-ok"), demanda("d-mista"), demanda("d-fora")];
    ligacoes = [
      { demanda_id: "d-ok", conversation_id: CONV_NO_ALCANCE },
      { demanda_id: "d-mista", conversation_id: CONV_NO_ALCANCE },
      { demanda_id: "d-mista", conversation_id: CONV_FORA },
      { demanda_id: "d-fora", conversation_id: CONV_FORA },
    ];
    conversasNoAlcance = [CONV_NO_ALCANCE];
    const r = await radar(FILTRO);
    expect(r.sem_proximo_passo.map((d) => d.id)).toEqual(["d-ok"]);
    expect(r.total_sem_proximo_passo).toBe(1);
  });

  it("a leitura das conversas ligadas leva o `.or()` do alcance (a decisão é do banco, não de um conjunto em memória)", async () => {
    demandas = [demanda("d1")];
    ligacoes = [{ demanda_id: "d1", conversation_id: CONV_NO_ALCANCE }];
    conversasNoAlcance = [CONV_NO_ALCANCE];
    await radar(FILTRO);
    const alcance = daTabela("conversations").find((c) => c.chamadas.some(([m, a]) => m === "in" && a[0] === "id"))!;
    expect(ors(alcance)).toEqual([FILTRO]);
  });

  it("FALHA FECHADA: erro ao ler as ligações ou as conversas do alcance SOBE; nenhuma demanda é devolvida", async () => {
    demandas = [demanda("d1")];
    ligacoes = [{ demanda_id: "d1", conversation_id: CONV_NO_ALCANCE }];
    conversasNoAlcance = [CONV_NO_ALCANCE];
    for (const erro of ["demanda_conversas", "conversations_alcance"] as const) {
      erroEm = erro;
      await expect(radar(FILTRO), erro).rejects.toThrow(/radar_alcance_/);
    }
  });

  it("ids em LOTES de até 100: 250 demandas viram 3 leituras de ligações, nunca uma URL gigante", async () => {
    demandas = Array.from({ length: 250 }, (_, i) => demanda(`d${i}`));
    await radar(FILTRO);
    const lotes = daTabela("demanda_conversas").map((c) => (c.chamadas.find(([m]) => m === "in")![1][1] as string[]).length);
    expect(lotes).toEqual([100, 100, 50]);
  });

  it("sem filtro: NENHUMA leitura de ligações (o caminho de hoje não ganha custo)", async () => {
    demandas = [demanda("d1")];
    await radar(null);
    expect(daTabela("demanda_conversas")).toHaveLength(0);
  });
});

describe("radar de risco: retorno e compromisso seguem a conversa", () => {
  const retorno = (quando: string, conversationId?: string) => ({
    contact_id: CONTATO,
    next_run_at: quando,
    payload: conversationId ? { conversation_id: conversationId } : {},
  });
  const agendado = { adiar: true, motivo: "agendado", appointment_id: "ap-1", reavaliar_em: "2026-12-10T10:00:00.000Z" };
  const verSoNoAlcance = () => {
    conversasDoContato = [{ id: CONV_NO_ALCANCE, contact_id: CONTATO, assignee_kind: null }];
  };

  it("o horário do retorno de conversa fora do alcance não sai; a classificação segue contando que há retorno", async () => {
    verSoNoAlcance();
    retornos = [retorno("2026-12-05T10:00:00Z", CONV_FORA)];
    const r = await radar(FILTRO);
    expect(r.items[0]).toMatchObject({ next_followup_at: null, in_flight: true, risk: "em_voo" });
  });

  it("devolve o retorno VISÍVEL mais próximo (no alcance ou sem conversa), não o mais próximo de todos", async () => {
    verSoNoAlcance();
    for (const visivel of [retorno("2026-12-07T10:00:00Z", CONV_NO_ALCANCE), retorno("2026-12-07T10:00:00Z")]) {
      retornos = [retorno("2026-12-05T10:00:00Z", CONV_FORA), visivel];
      expect((await radar(FILTRO)).items[0]!.next_followup_at).toBe("2026-12-07T10:00:00Z");
    }
  });

  it("compromisso de conversa fora do alcance: somem o id e o horário de reavaliação", async () => {
    verSoNoAlcance();
    protecao = new Map([[CONTATO, agendado]]);
    compromissos = [{ id: "ap-1", conversation_id: CONV_FORA }];
    const r = await radar(FILTRO);
    expect(r.items[0]!.agenda).toEqual({ adiar: true, motivo: "agendado", appointment_id: null, reavaliar_em: null });
  });

  it("compromisso no alcance, ou sem conversa, sai inteiro; sem filtro, nada é lido nem escondido", async () => {
    verSoNoAlcance();
    protecao = new Map([[CONTATO, agendado]]);
    for (const conversation_id of [CONV_NO_ALCANCE, null]) {
      compromissos = [{ id: "ap-1", conversation_id }];
      expect((await radar(FILTRO)).items[0]!.agenda, String(conversation_id)).toEqual(agendado);
    }
    consultas = [];
    compromissos = [{ id: "ap-1", conversation_id: CONV_FORA }];
    retornos = [retorno("2026-12-05T10:00:00Z", CONV_FORA)];
    const r = await radar(null);
    expect(r.items[0]!.agenda).toEqual(agendado);
    expect(r.items[0]!.next_followup_at).toBe("2026-12-05T10:00:00Z");
    expect(daTabela("calendar_appointments")).toHaveLength(0);
  });

  it("FALHA FECHADA: erro ao ler a conversa do compromisso sobe", async () => {
    verSoNoAlcance();
    protecao = new Map([[CONTATO, agendado]]);
    erroEm = "calendar_appointments";
    await expect(radar(FILTRO)).rejects.toThrow(/radar_alcance_agenda_failed/);
  });
});
