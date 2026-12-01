/**
 * Rotas de departamentos (PRD-01 / #67, T5a): papel, suporte somente leitura, nome (validação e unicidade),
 * filtro de organização, `Idempotency-Key`, e o apagar que recusa um setor com conversas (N1, RF-13).
 * O isolamento entre organizações e as policies sob RLS são medidos no banco, em
 * `tests/invariants/departamentos-estrutura.test.ts`.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "22222222-2222-4222-8222-222222222222";
const OUTRA_ORG = "99999999-9999-4999-8999-999999999999";
const USER = "11111111-1111-4111-8111-111111111111";
const SETOR = "55555555-5555-4555-8555-555555555555";

interface Consulta {
  tabela: string;
  operacao: string;
  filtros: Array<[string, string, unknown]>;
  linha?: Record<string, unknown>;
  limite?: number;
}

const consultas: Consulta[] = [];
const auditadas: Array<Record<string, unknown>> = [];
let papel = "admin";
let suporteBloqueia = false;
let erroDoInsert: { code: string; message: string } | null = null;
let erroDoUpdate: { code: string; message: string } | null = null;
let erroDoDelete: { code: string; message: string } | null = null;
let setorExiste = true;
let conversasNoSetor = 0;
/** O que a contagem de conversas devolve DEPOIS de o `delete` falhar (a corrida: uma conversa chegou no meio). */
let conversasDepoisDoErro: number | null = null;
let membrosNoSetor = 2;
let linhasDaLista = 1;

const ORDEM = ["viewer", "agent", "manager", "admin"];

vi.mock("@/lib/audit", () => ({
  audit: vi.fn(async (e: Record<string, unknown>) => {
    auditadas.push(e);
  }),
}));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async (minimo: string) =>
    ORDEM.indexOf(papel) >= ORDEM.indexOf(minimo)
      ? { ok: true, user: { id: USER, idioma: "pt-BR" }, org: { orgId: ORG } }
      : { ok: false, response: new Response(null, { status: 403 }) },
  ),
}));
vi.mock("@/lib/impersonate/support", () => ({
  requireSupportWrite: vi.fn(async () => (suporteBloqueia ? new Response(null, { status: 403 }) : null)),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => clienteFalso() }));

const setor = { id: SETOR, organization_id: ORG, name: "Comercial", created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z" };

function clienteFalso() {
  return {
    from(tabela: string) {
      const consulta: Consulta = { tabela, operacao: "select", filtros: [] };
      consultas.push(consulta);
      const resposta = () => {
        if (consulta.operacao === "insert" && erroDoInsert) return { data: null, error: erroDoInsert };
        if (consulta.operacao === "update" && erroDoUpdate) return { data: null, error: erroDoUpdate };
        if (consulta.operacao === "delete" && erroDoDelete) return { data: null, error: erroDoDelete };
        if (tabela === "departments") {
          if (consulta.operacao === "select" && consulta.limite) {
            return { data: Array.from({ length: linhasDaLista }, () => setor), error: null };
          }
          return { data: setorExiste ? [setor] : [], error: null };
        }
        if (tabela === "conversations") {
          const jaTentouApagar = consultas.some((c) => c.tabela === "departments" && c.operacao === "delete");
          const n = jaTentouApagar && conversasDepoisDoErro !== null ? conversasDepoisDoErro : conversasNoSetor;
          return { data: null, error: null, count: n };
        }
        if (tabela === "department_members") return { data: null, error: null, count: membrosNoSetor };
        return { data: [], error: null, count: 0 };
      };
      const cadeia: Record<string, unknown> = new Proxy(
        {},
        {
          get(_alvo, metodo: string) {
            if (metodo === "then") {
              return (resolve: (v: unknown) => unknown) => Promise.resolve(resposta()).then(resolve);
            }
            if (metodo === "maybeSingle" || metodo === "single") {
              return async () => {
                const r = resposta();
                return { ...r, data: tabela === "idempotency_keys" ? idempotenciaGuardada : (r.data?.[0] ?? null) };
              };
            }
            return (a: unknown, b: unknown) => {
              if (["insert", "update", "delete"].includes(metodo)) {
                consulta.operacao = metodo;
                consulta.linha = a as Record<string, unknown>;
              }
              if (metodo === "limit") consulta.limite = a as number;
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

let idempotenciaGuardada: Record<string, unknown> | null = null;

type InitDaRequisicao = ConstructorParameters<typeof NextRequest>[1];
function req(url: string, init?: InitDaRequisicao) {
  return new NextRequest(`http://localhost${url}`, init);
}
const json = (corpo: unknown, headers: Record<string, string> = {}): NonNullable<InitDaRequisicao> => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(corpo),
});
const corpoDe = async (r: Response) => (await r.json()) as { data?: unknown; error?: { code: string; details?: Record<string, unknown> }; meta?: Record<string, unknown> };
const doBanco = (tabela: string, operacao: string) => consultas.filter((c) => c.tabela === tabela && c.operacao === operacao);
/** A primeira consulta daquela operação; falha com mensagem clara se ela não aconteceu. */
function primeira(tabela: string, operacao: string): Consulta {
  const c = doBanco(tabela, operacao)[0];
  if (!c) throw new Error(`nenhum ${operacao} em ${tabela}`);
  return c;
}

beforeEach(() => {
  consultas.length = 0;
  auditadas.length = 0;
  papel = "admin";
  suporteBloqueia = false;
  erroDoInsert = null;
  erroDoUpdate = null;
  erroDoDelete = null;
  setorExiste = true;
  conversasNoSetor = 0;
  conversasDepoisDoErro = null;
  membrosNoSetor = 2;
  linhasDaLista = 1;
  idempotenciaGuardada = null;
});

describe("GET /departments", () => {
  it("o agent lista os setores da própria organização, e o filtro de organização vai na consulta", async () => {
    papel = "agent";
    const { GET } = await import("./route");
    const r = await GET(req("/api/v1/departments"));
    expect(r.status).toBe(200);
    expect(((await corpoDe(r)).data as unknown[]).length).toBe(1);
    const lista = primeira("departments", "select");
    expect(lista.filtros).toContainEqual(["eq", "organization_id", ORG]);
  });

  it("o viewer não lista (a leitura é de agent para cima)", async () => {
    papel = "viewer";
    const { GET } = await import("./route");
    expect((await GET(req("/api/v1/departments"))).status).toBe(403);
    expect(consultas).toHaveLength(0);
  });

  it("acima do teto da página a resposta diz que há mais, e não corta em silêncio", async () => {
    linhasDaLista = 501;
    const { GET } = await import("./route");
    const r = await GET(req("/api/v1/departments"));
    const corpo = await corpoDe(r);
    expect((corpo.data as unknown[]).length).toBe(500);
    expect(corpo.meta).toMatchObject({ has_more: true });
  });
});

describe("POST /departments", () => {
  it("o admin cria; o nome é aparado, a organização vem da sessão (nunca do corpo) e a ação é auditada", async () => {
    const { POST } = await import("./route");
    const r = await POST(req("/api/v1/departments", json({ name: "  Comercial  ", organization_id: OUTRA_ORG })));
    expect(r.status).toBe(201);
    const insert = primeira("departments", "insert");
    expect(insert.linha).toMatchObject({ name: "Comercial", organization_id: ORG });
    expect(insert.linha).not.toHaveProperty("created_by_user_id");
    expect(auditadas.at(-1)).toMatchObject({
      action: "department.created",
      actorUserId: USER,
      organizationId: ORG,
      resourceType: "department",
      resourceId: SETOR,
    });
  });

  it("manager e agent recebem 403 e nada é gravado (criar setor é só do admin)", async () => {
    const { POST } = await import("./route");
    for (const p of ["manager", "agent", "viewer"]) {
      papel = p;
      expect((await POST(req("/api/v1/departments", json({ name: "Suporte" })))).status).toBe(403);
    }
    expect(doBanco("departments", "insert")).toHaveLength(0);
  });

  it("sessão de suporte somente leitura: 403 e nada gravado", async () => {
    suporteBloqueia = true;
    const { POST } = await import("./route");
    expect((await POST(req("/api/v1/departments", json({ name: "Suporte" })))).status).toBe(403);
    expect(consultas).toHaveLength(0);
  });

  it("nome vazio, só espaços ou acima de 60 caracteres: 422, e nada gravado", async () => {
    const { POST } = await import("./route");
    for (const name of ["", "   ", "x".repeat(61)]) {
      const r = await POST(req("/api/v1/departments", json({ name })));
      expect(r.status, JSON.stringify(name)).toBe(422);
    }
    expect(doBanco("departments", "insert")).toHaveLength(0);
  });

  it("60 caracteres exatos passam", async () => {
    const { POST } = await import("./route");
    expect((await POST(req("/api/v1/departments", json({ name: "x".repeat(60) })))).status).toBe(201);
  });

  it("nome repetido na organização (sem diferenciar caixa, pelo índice único): 409 department_name_taken", async () => {
    erroDoInsert = { code: "23505", message: "duplicate key value violates unique constraint uq_departments_org_name" };
    const { POST } = await import("./route");
    const r = await POST(req("/api/v1/departments", json({ name: "comercial" })));
    expect(r.status).toBe(409);
    expect((await corpoDe(r)).error?.code).toBe("department_name_taken");
    expect(auditadas).toHaveLength(0);
  });

  it("Idempotency-Key repetida devolve a resposta guardada e NÃO grava de novo", async () => {
    idempotenciaGuardada = { response_body: setor };
    const { POST } = await import("./route");
    const r = await POST(req("/api/v1/departments", json({ name: "Comercial" }, { "Idempotency-Key": "chave-1" })));
    expect(r.status).toBe(200);
    expect(doBanco("departments", "insert")).toHaveLength(0);
    expect(auditadas).toHaveLength(0);
  });

  it("com Idempotency-Key nova, grava e guarda a resposta para a próxima", async () => {
    const { POST } = await import("./route");
    await POST(req("/api/v1/departments", json({ name: "Comercial" }, { "Idempotency-Key": "chave-2" })));
    expect(primeira("idempotency_keys", "insert").linha).toMatchObject({ organization_id: ORG, key: "chave-2", endpoint: "/api/v1/departments" });
  });
});

describe("PATCH /departments/[id]", () => {
  const patch = (corpo: unknown) => req(`/api/v1/departments/${SETOR}`, { ...json(corpo), method: "PATCH" });
  const ctx = (id = SETOR) => ({ params: Promise.resolve({ id }) });

  it("o admin renomeia, só dentro da própria organização, e a ação é auditada", async () => {
    const { PATCH } = await import("./[id]/route");
    const r = await PATCH(patch({ name: " Vendas " }), ctx());
    expect(r.status).toBe(200);
    const update = primeira("departments", "update");
    expect(update.linha).toEqual({ name: "Vendas" });
    expect(update.filtros).toContainEqual(["eq", "organization_id", ORG]);
    expect(update.filtros).toContainEqual(["eq", "id", SETOR]);
    expect(auditadas.at(-1)).toMatchObject({ action: "department.updated", resourceType: "department", resourceId: SETOR });
  });

  it("manager e agent recebem 403 e nada é gravado", async () => {
    const { PATCH } = await import("./[id]/route");
    for (const p of ["manager", "agent"]) {
      papel = p;
      expect((await PATCH(patch({ name: "Vendas" }), ctx())).status).toBe(403);
    }
    expect(doBanco("departments", "update")).toHaveLength(0);
  });

  it("setor que não existe (ou é de outra organização): 404; id que não é uuid: 404 sem tocar no banco", async () => {
    const { PATCH } = await import("./[id]/route");
    setorExiste = false;
    expect((await PATCH(patch({ name: "Vendas" }), ctx())).status).toBe(404);
    consultas.length = 0;
    expect((await PATCH(patch({ name: "Vendas" }), ctx("nao-e-uuid"))).status).toBe(404);
    expect(consultas).toHaveLength(0);
  });

  it("nome inválido: 422; nome repetido: 409 department_name_taken", async () => {
    const { PATCH } = await import("./[id]/route");
    expect((await PATCH(patch({ name: "" }), ctx())).status).toBe(422);
    erroDoUpdate = { code: "23505", message: "duplicate key" };
    const r = await PATCH(patch({ name: "Suporte" }), ctx());
    expect(r.status).toBe(409);
    expect((await corpoDe(r)).error?.code).toBe("department_name_taken");
  });
});

describe("DELETE /departments/[id]", () => {
  const del = () => req(`/api/v1/departments/${SETOR}`, { method: "DELETE" });
  const ctx = () => ({ params: Promise.resolve({ id: SETOR }) });

  it("setor sem conversas: apaga, responde 204 e audita com quantos vínculos de operador saíram junto", async () => {
    const { DELETE } = await import("./[id]/route");
    const r = await DELETE(del(), ctx());
    expect(r.status).toBe(204);
    const apagar = primeira("departments", "delete");
    expect(apagar.filtros).toContainEqual(["eq", "organization_id", ORG]);
    expect(apagar.filtros).toContainEqual(["eq", "id", SETOR]);
    const vinculos = primeira("department_members", "select");
    expect(vinculos.filtros).toContainEqual(["eq", "organization_id", ORG]);
    expect(vinculos.filtros).toContainEqual(["eq", "department_id", SETOR]);
    expect(auditadas.at(-1)).toMatchObject({
      action: "department.deleted",
      resourceId: SETOR,
      metadata: { name: "Comercial", membros_desvinculados: 2 },
    });
  });

  it("setor COM conversas: 409 department_not_empty com a contagem, e NADA é apagado nem auditado (N1, RF-13)", async () => {
    conversasNoSetor = 7;
    const { DELETE } = await import("./[id]/route");
    const r = await DELETE(del(), ctx());
    expect(r.status).toBe(409);
    const corpo = await corpoDe(r);
    expect(corpo.error?.code).toBe("department_not_empty");
    expect(corpo.error?.details).toEqual({ conversation_count: 7 });
    expect(doBanco("departments", "delete")).toHaveLength(0);
    expect(auditadas).toHaveLength(0);
  });

  it("a contagem de conversas é da organização e do setor, e é o que decide", async () => {
    conversasNoSetor = 1;
    const { DELETE } = await import("./[id]/route");
    await DELETE(del(), ctx());
    const contagem = primeira("conversations", "select");
    expect(contagem.filtros).toContainEqual(["eq", "organization_id", ORG]);
    expect(contagem.filtros).toContainEqual(["eq", "department_id", SETOR]);
  });

  it("corrida: uma conversa chega depois da contagem e o banco recusa (23503): o 409 sai com a contagem nova", async () => {
    erroDoDelete = { code: "23503", message: 'violates foreign key constraint "conversations_department_fk"' };
    conversasDepoisDoErro = 3;
    const { DELETE } = await import("./[id]/route");
    const r = await DELETE(del(), ctx());
    expect(r.status).toBe(409);
    const corpo = await corpoDe(r);
    expect(corpo.error?.code).toBe("department_not_empty");
    expect(corpo.error?.details).toEqual({ conversation_count: 3 });
    expect(auditadas).toHaveLength(0);
  });

  it("setor que não existe: 404, sem apagar", async () => {
    setorExiste = false;
    const { DELETE } = await import("./[id]/route");
    expect((await DELETE(del(), ctx())).status).toBe(404);
    expect(doBanco("departments", "delete")).toHaveLength(0);
  });

  it("manager e agent recebem 403; sessão de suporte somente leitura também", async () => {
    const { DELETE } = await import("./[id]/route");
    for (const p of ["manager", "agent"]) {
      papel = p;
      expect((await DELETE(del(), ctx())).status).toBe(403);
    }
    papel = "admin";
    suporteBloqueia = true;
    expect((await DELETE(del(), ctx())).status).toBe(403);
    expect(doBanco("departments", "delete")).toHaveLength(0);
  });
});
