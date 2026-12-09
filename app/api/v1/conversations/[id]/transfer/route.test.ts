/**
 * `POST /conversations/[id]/transfer` — a regra B do dono (RF-15, #67, T5c-2): o `agent` não passa conversa para quem é de
 * fora do setor dela; `manager` e `admin` passam para qualquer um. Os três casos de borda de 2026-12-01 (conversa sem setor,
 * destino sem departamento, interruptor desligado) e a falha fechada: se não dá para ler o setor ou o interruptor, o `agent`
 * NÃO transfere. A regra pura está em `lib/departamentos/transferencia-entre-setores.test.ts`.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "22222222-2222-4222-8222-222222222222";
const USER = "11111111-1111-4111-8111-111111111111";
const DESTINO = "33333333-3333-4333-8333-333333333333";
const CONVERSA = "44444444-4444-4444-8444-444444444444";
const SETOR_A = "aaaaaaaa-0000-4000-8000-000000000001";
const SETOR_B = "bbbbbbbb-0000-4000-8000-000000000002";

interface Consulta {
  cliente: "sessao" | "admin";
  tabela: string;
  filtros: Array<[string, string, unknown]>;
}

const consultas: Consulta[] = [];
const rpcs: Array<{ nome: string; args: Record<string, unknown> }> = [];
const auditadas: Array<Record<string, unknown>> = [];
let papel = "agent";
let suporteBloqueia = false;
let setorLigado = true;
let conversaExiste = true;
let setorDaConversa: string | null = SETOR_A;
let papelDoDestino: string | null = "agent";
let setoresDoDestino: string[] = [SETOR_A];
let falhaNaConversa = false;
let falhaNoContexto = false;
let falhaNosSetores = false;
let falhaNosPapeis = false;
let semChave = false;
let falhaNaAtribuicao = false;
let unidadeLigada = false;
let unidadesDoDestino: string[] = [];
const UNIDADE_A = "cccccccc-0000-4000-8000-000000000001";
const UNIDADE_B = "dddddddd-0000-4000-8000-000000000002";

const ORDEM = ["viewer", "agent", "manager", "admin"];

vi.mock("@/lib/audit", () => ({
  audit: vi.fn(async (e: Record<string, unknown>) => {
    auditadas.push(e);
  }),
  isServiceRoleConfigured: () => !semChave,
}));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async (minimo: string) =>
    ORDEM.indexOf(papel) >= ORDEM.indexOf(minimo)
      ? { ok: true, user: { id: USER, idioma: "pt-BR" }, org: { orgId: ORG, role: papel } }
      : { ok: false, response: new Response(null, { status: 403 }) },
  ),
}));
vi.mock("@/lib/impersonate/support", () => ({
  requireSupportWrite: vi.fn(async () => (suporteBloqueia ? new Response(null, { status: 403 }) : null)),
}));
vi.mock("@/lib/inbox/atividade-de-comando", () => ({ registrarTrocaDeComando: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => clienteFalso("sessao") }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => clienteFalso("admin") }));

const conversa = { id: CONVERSA, organization_id: ORG, contact_id: "cc", assigned_to_user_id: DESTINO };

function clienteFalso(cliente: "sessao" | "admin") {
  return {
    rpc(nome: string, args: Record<string, unknown>) {
      rpcs.push({ nome, args });
      if (nome === "fn_conversation_assign" && falhaNaAtribuicao) return Promise.resolve({ data: null, error: { message: "falhou" } });
      if (nome === "fn_conversation_assign") return Promise.resolve({ data: [conversa], error: null });
      return Promise.resolve({ data: null, error: null });
    },
    from(tabela: string) {
      const consulta: Consulta = { cliente, tabela, filtros: [] };
      consultas.push(consulta);
      let unica = false;
      const resposta = (): { data: unknown; error: { message: string } | null } => {
        if (tabela === "conversations") {
          if (falhaNaConversa) return { data: null, error: { message: "falhou" } };
          return { data: conversaExiste ? { department_id: setorDaConversa } : null, error: null };
        }
        if (tabela === "organizations") {
          if (falhaNoContexto) return { data: null, error: { message: "falhou" } };
          return { data: { settings: { department_isolation: { enabled: setorLigado }, unit_access: { enabled: unidadeLigada } } }, error: null };
        }
        if (tabela === "user_organizations") {
          if (falhaNosPapeis) return { data: null, error: { message: "falhou" } };
          if (unica) return { data: papelDoDestino ? { role: papelDoDestino } : null, error: null };
          return { data: papelDoDestino ? [{ user_id: DESTINO, role: papelDoDestino }] : [], error: null };
        }
        if (tabela === "manager_units") return { data: unidadesDoDestino.map((u) => ({ user_id: DESTINO, unit_id: u })), error: null };
        if (tabela === "departments") return { data: [{ id: SETOR_A, unit_id: UNIDADE_A }], error: null };
        if (tabela === "department_members") {
          if (falhaNosSetores) return { data: null, error: { message: "falhou" } };
          return { data: setoresDoDestino.map((d) => ({ user_id: DESTINO, department_id: d })), error: null };
        }
        return { data: [], error: null };
      };
      const cadeia: Record<string, unknown> = new Proxy(
        {},
        {
          get(_alvo, metodo: string) {
            if (metodo === "then") return (resolve: (v: unknown) => unknown) => Promise.resolve(resposta()).then(resolve);
            if (metodo === "maybeSingle" || metodo === "single") {
              return async () => {
                unica = true;
                return resposta();
              };
            }
            return (a: unknown, b: unknown) => {
              if (["eq", "is", "in"].includes(metodo)) consulta.filtros.push([metodo, a as string, b]);
              return cadeia;
            };
          },
        },
      );
      return cadeia;
    },
  };
}

function transferir(corpo: unknown = { to_user_id: DESTINO }) {
  return new NextRequest(`http://localhost/api/v1/conversations/${CONVERSA}/transfer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
  });
}
const ctx = () => ({ params: Promise.resolve({ id: CONVERSA }) });
const atribuiu = () => rpcs.some((r) => r.nome === "fn_conversation_assign");
const codigoDe = async (r: Response) => ((await r.json()) as { error?: { code: string } }).error?.code;

beforeEach(() => {
  consultas.length = 0;
  rpcs.length = 0;
  auditadas.length = 0;
  papel = "agent";
  suporteBloqueia = false;
  setorLigado = true;
  conversaExiste = true;
  setorDaConversa = SETOR_A;
  papelDoDestino = "agent";
  setoresDoDestino = [SETOR_A];
  falhaNaConversa = false;
  falhaNoContexto = false;
  falhaNosSetores = false;
  falhaNosPapeis = false;
  semChave = false;
  falhaNaAtribuicao = false;
  unidadeLigada = false;
  unidadesDoDestino = [];
});

describe("agent, interruptor ligado, conversa COM setor", () => {
  it("destino do MESMO setor: transfere, e a atribuição e o audit acontecem", async () => {
    const { POST } = await import("./route");
    const r = await POST(transferir(), ctx());
    expect(r.status).toBe(200);
    expect(atribuiu()).toBe(true);
    expect(auditadas.at(-1)).toMatchObject({ action: "conversation.transferred", resourceId: CONVERSA });
  });

  it("destino de OUTRO setor: 403 forbidden_role, e NADA é atribuído nem auditado", async () => {
    setoresDoDestino = [SETOR_B];
    const { POST } = await import("./route");
    const r = await POST(transferir(), ctx());
    expect(r.status).toBe(403);
    expect(await codigoDe(r)).toBe("forbidden_role");
    expect(atribuiu()).toBe(false);
    expect(auditadas).toHaveLength(0);
  });

  it("destino SEM departamento nenhum: 403, e nada é atribuído", async () => {
    setoresDoDestino = [];
    const { POST } = await import("./route");
    expect((await POST(transferir(), ctx())).status).toBe(403);
    expect(atribuiu()).toBe(false);
  });

  it("destino em vários setores, um deles o da conversa: transfere", async () => {
    setoresDoDestino = [SETOR_B, SETOR_A];
    const { POST } = await import("./route");
    expect((await POST(transferir(), ctx())).status).toBe(200);
  });
});

describe("os casos de borda decididos em 2026-12-01", () => {
  it("conversa SEM setor: o agent transfere livremente, mesmo para quem não tem setor", async () => {
    setorDaConversa = null;
    setoresDoDestino = [SETOR_B];
    const { POST } = await import("./route");
    expect((await POST(transferir(), ctx())).status).toBe(200);
    expect(atribuiu()).toBe(true);
  });

  it("interruptor de setor DESLIGADO: a regra não vale", async () => {
    setorLigado = false;
    setoresDoDestino = [SETOR_B];
    const { POST } = await import("./route");
    expect((await POST(transferir(), ctx())).status).toBe(200);
    expect(atribuiu()).toBe(true);
  });
});

describe("manager e admin", () => {
  it.each(["manager", "admin"])("%s transfere para outro setor, e a regra nem lê os setores", async (p) => {
    papel = p;
    setoresDoDestino = [SETOR_B];
    const { POST } = await import("./route");
    expect((await POST(transferir(), ctx())).status).toBe(200);
    expect(atribuiu()).toBe(true);
    expect(consultas.some((c) => c.tabela === "department_members")).toBe(false);
  });
});

describe("falha fechada: o agent NÃO transfere se não dá para decidir", () => {
  it.each([
    ["a conversa", () => (falhaNaConversa = true)],
    ["o interruptor de setor", () => (falhaNoContexto = true)],
    ["os setores do destino", () => (falhaNosSetores = true)],
  ])("não conseguiu ler %s: 500 e nada atribuído", async (_nome, quebrar) => {
    quebrar();
    const { POST } = await import("./route");
    const r = await POST(transferir(), ctx());
    expect(r.status).toBe(500);
    // O texto do banco fica no log; a resposta não o devolve (o mesmo ponto do review do #192).
    expect(await r.text()).not.toContain("falhou");
    expect(atribuiu()).toBe(false);
    expect(auditadas).toHaveLength(0);
  });

  it("conversa que o agent não enxerga (a RLS devolve vazio): 404, e nada atribuído", async () => {
    conversaExiste = false;
    const { POST } = await import("./route");
    expect((await POST(transferir(), ctx())).status).toBe(404);
    expect(atribuiu()).toBe(false);
  });
});

describe("destino gerente ou administrador (dono, 2026-12-02)", () => {
  it.each(["manager", "admin"])("agent transfere para um %s que não é do setor da conversa", async (p) => {
    papelDoDestino = p;
    setoresDoDestino = [SETOR_B];
    const { POST } = await import("./route");
    expect((await POST(transferir(), ctx())).status).toBe(200);
    expect(atribuiu()).toBe(true);
  });

  it("com destino manager a rota nem lê os setores, então falha neles não barra", async () => {
    papelDoDestino = "manager";
    falhaNosSetores = true;
    const { POST } = await import("./route");
    expect((await POST(transferir(), ctx())).status).toBe(200);
    expect(consultas.some((c) => c.tabela === "department_members")).toBe(false);
  });
});

describe("o destino não dispensa o agent de enxergar a conversa", () => {
  it.each(["manager", "admin"])("destino %s e conversa que o agent não enxerga: 404, nada atribuído nem auditado", async (p) => {
    papelDoDestino = p;
    conversaExiste = false;
    const { POST } = await import("./route");
    const r = await POST(transferir(), ctx());
    expect(r.status).toBe(404);
    expect(atribuiu()).toBe(false);
    expect(auditadas).toHaveLength(0);
  });

  it("destino manager e a leitura da conversa falha: 500 e nada atribuído", async () => {
    papelDoDestino = "manager";
    falhaNaConversa = true;
    const { POST } = await import("./route");
    expect((await POST(transferir(), ctx())).status).toBe(500);
    expect(atribuiu()).toBe(false);
  });

  it("sem a chave de serviço, conversa que o agent não enxerga: 404", async () => {
    semChave = true;
    conversaExiste = false;
    const { POST } = await import("./route");
    expect((await POST(transferir(), ctx())).status).toBe(404);
    expect(atribuiu()).toBe(false);
  });
});

describe("sem a chave de serviço não dá para ler os setores do destino", () => {
  it("agent e conversa COM setor: 500 e nada atribuído (antes, transferia)", async () => {
    semChave = true;
    const { POST } = await import("./route");
    expect((await POST(transferir(), ctx())).status).toBe(500);
    expect(atribuiu()).toBe(false);
  });
  it("conversa SEM setor continua transferível", async () => {
    semChave = true;
    setorDaConversa = null;
    const { POST } = await import("./route");
    expect((await POST(transferir(), ctx())).status).toBe(200);
  });
  it("manager segue transferindo", async () => {
    semChave = true;
    papel = "manager";
    const { POST } = await import("./route");
    expect((await POST(transferir(), ctx())).status).toBe(200);
  });
});

describe("os 500 antigos da rota não devolvem o texto do banco", () => {
  it.each([
    ["a leitura do destino", () => (falhaNosPapeis = true)],
    ["a atribuição", () => (falhaNaAtribuicao = true)],
  ])("falha em %s", async (_nome, quebrar) => {
    quebrar();
    const { POST } = await import("./route");
    const r = await POST(transferir(), ctx());
    expect(r.status).toBe(500);
    expect(await r.text()).not.toContain("falhou");
    expect(auditadas).toHaveLength(0);
  });
});

describe("filtros de organização nas leituras da regra", () => {
  it("a conversa e os setores do destino são lidos NA organização", async () => {
    const { POST } = await import("./route");
    await POST(transferir(), ctx());
    const conv = consultas.find((c) => c.tabela === "conversations");
    expect(conv?.cliente).toBe("sessao");
    expect(conv?.filtros).toContainEqual(["eq", "organization_id", ORG]);
    expect(conv?.filtros).toContainEqual(["eq", "id", CONVERSA]);
    const setores = consultas.find((c) => c.tabela === "department_members");
    expect(setores?.filtros).toContainEqual(["eq", "organization_id", ORG]);
  });
});

describe("o que já era regra antes e não pode regredir", () => {
  it("destino viewer: 422, sem atribuir", async () => {
    papelDoDestino = "viewer";
    const { POST } = await import("./route");
    expect((await POST(transferir(), ctx())).status).toBe(422);
    expect(atribuiu()).toBe(false);
  });

  it("destino que não é membro ativo: 422", async () => {
    papelDoDestino = null;
    const { POST } = await import("./route");
    expect((await POST(transferir(), ctx())).status).toBe(422);
    expect(atribuiu()).toBe(false);
  });

  it("viewer recebe 403 e sessão de suporte somente leitura também", async () => {
    const { POST } = await import("./route");
    papel = "viewer";
    expect((await POST(transferir(), ctx())).status).toBe(403);
    papel = "agent";
    suporteBloqueia = true;
    expect((await POST(transferir(), ctx())).status).toBe(403);
    expect(atribuiu()).toBe(false);
  });
});

describe("acesso por unidade ligado: destino gerente sem alcance da unidade da conversa (spec 263)", () => {
  it("gerente de OUTRA unidade: recusa 422 e NÃO atribui (a conversa sumiria para ele)", async () => {
    papel = "manager";
    papelDoDestino = "manager";
    unidadeLigada = true;
    unidadesDoDestino = [UNIDADE_B];
    const { POST } = await import("./route");
    const r = await POST(transferir(), ctx());
    expect(r.status).toBe(422);
    expect(atribuiu()).toBe(false);
  });

  it("gerente da MESMA unidade: transfere", async () => {
    papel = "manager";
    papelDoDestino = "manager";
    unidadeLigada = true;
    unidadesDoDestino = [UNIDADE_A];
    const { POST } = await import("./route");
    const r = await POST(transferir(), ctx());
    expect(r.status).toBe(200);
    expect(atribuiu()).toBe(true);
  });

  it("com o interruptor DESLIGADO o gerente recebe de qualquer unidade, como antes", async () => {
    papel = "manager";
    papelDoDestino = "manager";
    unidadeLigada = false;
    unidadesDoDestino = [UNIDADE_B];
    const { POST } = await import("./route");
    const r = await POST(transferir(), ctx());
    expect(r.status).toBe(200);
    expect(atribuiu()).toBe(true);
  });
});
