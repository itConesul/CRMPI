/**
 * `POST /ai/cases/[id]/reply` — a visibilidade de setor (#67, T3.5, CA-1 e CA-5). A rota lê o caso com `pg`, que ignora a RLS, e
 * a resposta ENVIA mensagem ao lead; o `agent` que não enxerga a conversa do caso não o lê nem age sobre ele.
 *
 * O que ESTE teste prova: o filtro que a rota monta (SQL e parâmetros, vindos de `fragmentoSql`) para cada papel, que um caso
 * escondido responde `404` SEM tocar em transição, fila nem handoff, e que falha ao carregar o ator é erro, nunca consulta sem
 * filtro. O que NÃO prova: que o SQL devolve as linhas certas num Postgres real (CA-2, invariante, fica com o CI).
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "22222222-2222-4222-8222-222222222222";
const USER = "11111111-1111-4111-8111-111111111111";
const CASO = "44444444-4444-4444-8444-444444444444";
const SETOR_A = "aaaaaaaa-0000-4000-8000-000000000001";

const queries: Array<{ sql: string; params: unknown[] }> = [];
const efeitos: string[] = [];
let papel = "agent";
let modo: string | undefined = "own";
let setores: string[] = [];
let linhaDoCaso: Record<string, unknown> | null = null;
let falhaNoAtor = false;
let falhaNoContexto = false;
let setorLigado = false;

const ORDEM = ["viewer", "agent", "manager", "admin"];

vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async (minimo: string) =>
    ORDEM.indexOf(papel) >= ORDEM.indexOf(minimo)
      ? { ok: true, user: { id: USER, idioma: "pt-BR" }, org: { orgId: ORG, role: papel } }
      : { ok: false, response: new Response(null, { status: 403 }) },
  ),
}));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/agent-engine/obs/logger", () => ({ createLogger: () => ({ error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/agent-engine/queue/queue", () => ({
  enqueueJob: vi.fn(async () => {
    efeitos.push("enqueue");
  }),
}));
vi.mock("@/lib/agent-engine/agent/human-handoff", () => ({
  performHumanHandoff: vi.fn(async () => {
    efeitos.push("handoff");
  }),
}));
vi.mock("@/lib/ai/handoff/aviso-ao-lead", () => ({ avisarLeadDoCrm: vi.fn(async () => null) }));
vi.mock("@/lib/agent-engine/agent/human-cases", () => ({
  resolveCaseFromHuman: vi.fn(async () => {
    efeitos.push("transicao");
    return true;
  }),
  markAwaitingLead: vi.fn(async () => {
    efeitos.push("transicao");
    return true;
  }),
  escalateCase: vi.fn(async () => {
    efeitos.push("transicao");
    return true;
  }),
  buildCaseSummary: vi.fn(() => ""),
}));
vi.mock("@/lib/agent-engine/db/request-pool", () => {
  const cliente = { query: vi.fn(async () => ({ rows: [] })), release: vi.fn() };
  return {
    getRequestPool: () => ({
      query: async (sql: string, params: unknown[]) => {
        queries.push({ sql, params });
        return { rows: linhaDoCaso === null ? [] : [linhaDoCaso] };
      },
      connect: async () => cliente,
    }),
  };
});
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from(tabela: string) {
      const cadeia: Record<string, unknown> = {
        select: () => cadeia,
        eq: () => cadeia,
        maybeSingle: async () =>
          falhaNoContexto
            ? { data: null, error: { message: "falhou" } }
            : { data: { settings: { ...(modo === undefined ? {} : { visibility_mode: modo }), department_isolation: { enabled: setorLigado } } }, error: null },
        then: (ok: (v: unknown) => unknown) =>
          ok(
            falhaNoAtor && tabela === "department_members"
              ? { data: null, error: { message: "falhou" } }
              : { data: setores.map((department_id) => ({ department_id })), error: null },
          ),
      };
      return cadeia;
    },
  }),
}));

import { POST } from "./route";

function chamar(action = "resolved") {
  return POST(
    new NextRequest(`http://localhost/api/v1/ai/cases/${CASO}/reply`, {
      method: "POST",
      body: JSON.stringify({ action, body: "ok" }),
    }),
    { params: Promise.resolve({ id: CASO }) },
  );
}

const caso = {
  status: "awaiting_human",
  title: "t",
  summary: "s",
  blocker: "b",
  conversation_id: "55555555-5555-4555-8555-555555555555",
  contact_id: "66666666-6666-4666-8666-666666666666",
  context_snapshot: null,
};

beforeEach(() => {
  setorLigado = false;
  queries.length = 0;
  efeitos.length = 0;
  papel = "agent";
  modo = "own";
  setores = [];
  linhaDoCaso = null;
  falhaNoAtor = false;
  falhaNoContexto = false;
});

describe("ai/cases/[id]/reply — o filtro de visibilidade na consulta do caso (CA-1)", () => {
  it("agent em `own`: a consulta só alcança conversa dele (o id dele vai como parâmetro) e o caso escondido é 404 sem efeito", async () => {
    linhaDoCaso = null; // o que o banco devolve quando o filtro esconde a linha
    const res = await chamar();

    expect(res.status).toBe(404);
    expect(queries).toHaveLength(1);
    expect(queries[0]?.sql).toContain("conv.assigned_to_user_id = $3::uuid");
    expect(queries[0]?.params).toEqual([ORG, CASO, USER]);
    expect(efeitos).toEqual([]); // nem transição, nem fila, nem handoff
  });

  it("agent em `own`: o dono do caso o alcança (a mesma consulta devolve a linha) e a ação segue", async () => {
    linhaDoCaso = caso;
    const res = await chamar();

    expect(res.status).toBe(200);
    expect(efeitos).toEqual(["transicao", "enqueue"]);
  });

  it("agent com o setor ligado (modo `all`): entra a cláusula de setor, com os setores dele em parâmetro", async () => {
    setores = [SETOR_A];
    setorLigado = true;
    modo = "all";
    linhaDoCaso = null;
    await chamar();

    expect(queries[0]?.sql).toContain("conv.department_id = any($");
    expect(queries[0]?.params).toContainEqual([SETOR_A]);
  });

  it("manager: a regra é `tudo` e a consulta não restringe por dono nem por setor", async () => {
    papel = "manager";
    linhaDoCaso = caso;
    const res = await chamar();

    expect(res.status).toBe(200);
    expect(queries[0]?.sql).toMatch(/and true$/);
    expect(queries[0]?.params).toEqual([ORG, CASO]);
  });

  it("escalate também passa pelo mesmo portão: caso escondido não aciona o handoff", async () => {
    linhaDoCaso = null;
    const res = await chamar("escalate");

    expect(res.status).toBe(404);
    expect(efeitos).toEqual([]);
  });
});

describe("ai/cases/[id]/reply — falha fechada (CA-5)", () => {
  it("setores do ator ilegíveis: 500 e NENHUMA consulta ao caso, nunca lista sem filtro", async () => {
    falhaNoAtor = true;
    linhaDoCaso = caso;
    const res = await chamar();

    expect(res.status).toBe(500);
    expect(queries).toEqual([]);
    expect(efeitos).toEqual([]);
  });

  it("contexto da organização ilegível: 500 e nenhuma consulta ao caso", async () => {
    falhaNoContexto = true;
    linhaDoCaso = caso;
    const res = await chamar();

    expect(res.status).toBe(500);
    expect(queries).toEqual([]);
    expect(efeitos).toEqual([]);
  });
});
