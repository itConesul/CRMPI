/**
 * Rotas de unidades (spec 263, PR1): papel, suporte somente leitura, nome (validação e unicidade), filtro de
 * organização, e o apagar que recusa unidade com departamento. O isolamento entre organizações e as policies sob RLS
 * são medidos no banco, em `tests/invariants/unidades-estrutura.test.ts`.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "22222222-2222-4222-8222-222222222222";
const USER = "11111111-1111-4111-8111-111111111111";
const UNIDADE = "66666666-6666-4666-8666-666666666666";

interface Consulta {
  tabela: string;
  operacao: string;
  filtros: Array<[string, string, unknown]>;
  linha?: Record<string, unknown>;
}

const consultas: Consulta[] = [];
const auditadas: Array<Record<string, unknown>> = [];
let papel = "admin";
let suporteBloqueia = false;
let erroDoInsert: { code: string; message: string } | null = null;
let erroDoUpdate: { code: string; message: string } | null = null;
let erroDoDelete: { code: string; message: string } | null = null;
let unidadeExiste = true;
let departamentosNaUnidade = 0;

const ORDEM = ["viewer", "agent", "manager", "admin"];

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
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

const unidade = { id: UNIDADE, organization_id: ORG, name: "Conesul PI", created_at: "2026-12-07T10:00:00Z", updated_at: "2026-12-07T10:00:00Z" };

function clienteFalso() {
  return {
    from(tabela: string) {
      const consulta: Consulta = { tabela, operacao: "select", filtros: [] };
      consultas.push(consulta);
      const resposta = (): { data: unknown; error: unknown; count?: number } => {
        if (consulta.operacao === "insert" && erroDoInsert) return { data: null, error: erroDoInsert };
        if (consulta.operacao === "update" && erroDoUpdate) return { data: null, error: erroDoUpdate };
        if (consulta.operacao === "delete" && erroDoDelete) return { data: null, error: erroDoDelete };
        if (tabela === "departments") return { data: null, error: null, count: departamentosNaUnidade };
        return { data: unidadeExiste ? [unidade] : [], error: null };
      };
      const cadeia: Record<string, unknown> = new Proxy(
        {},
        {
          get(_alvo, metodo: string) {
            if (metodo === "then") return (resolve: (v: unknown) => unknown) => Promise.resolve(resposta()).then(resolve);
            if (metodo === "maybeSingle" || metodo === "single") {
              return async () => {
                const r = resposta();
                return { ...r, data: (r.data as unknown[] | null)?.[0] ?? null };
              };
            }
            return (a: unknown, b: unknown) => {
              if (["insert", "update", "delete"].includes(metodo)) {
                consulta.operacao = metodo;
                consulta.linha = a as Record<string, unknown>;
              }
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

type Init = ConstructorParameters<typeof NextRequest>[1];
const req = (url: string, init?: Init) => new NextRequest(`http://localhost${url}`, init);
const json = (corpo: unknown, method = "POST"): NonNullable<Init> => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(corpo),
});
const corpoDe = async (r: Response) => (await r.json()) as { data?: unknown; error?: { code: string; details?: Record<string, unknown> } };
const doBanco = (tabela: string, operacao: string) => consultas.filter((c) => c.tabela === tabela && c.operacao === operacao);
const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  consultas.length = 0;
  auditadas.length = 0;
  papel = "admin";
  suporteBloqueia = false;
  erroDoInsert = erroDoUpdate = erroDoDelete = null;
  unidadeExiste = true;
  departamentosNaUnidade = 0;
});

describe("GET /units", () => {
  it("o agent lista as unidades, e o filtro de organização vai na consulta", async () => {
    papel = "agent";
    const { GET } = await import("./route");
    const r = await GET(req("/api/v1/units"));
    expect(r.status).toBe(200);
    expect(doBanco("organization_units", "select")[0]?.filtros).toContainEqual(["eq", "organization_id", ORG]);
  });

  it("o viewer não lista", async () => {
    papel = "viewer";
    const { GET } = await import("./route");
    expect((await GET(req("/api/v1/units"))).status).toBe(403);
    expect(consultas).toHaveLength(0);
  });
});

describe("POST /units", () => {
  it("o admin cria; a organização vem da sessão (nunca do corpo) e a ação é auditada", async () => {
    const { POST } = await import("./route");
    const r = await POST(req("/api/v1/units", json({ name: "  Conesul PI  ", organization_id: "outra" })));
    expect(r.status).toBe(201);
    expect(doBanco("organization_units", "insert")[0]?.linha).toEqual({ name: "Conesul PI", organization_id: ORG });
    expect(auditadas[0]).toMatchObject({ action: "unit.created", organizationId: ORG, resourceType: "organization_unit" });
  });

  it("manager e agent recebem 403 e nada é gravado", async () => {
    const { POST } = await import("./route");
    for (const p of ["manager", "agent"]) {
      papel = p;
      expect((await POST(req("/api/v1/units", json({ name: "X" })))).status).toBe(403);
    }
    expect(doBanco("organization_units", "insert")).toHaveLength(0);
  });

  it("sessão de suporte somente leitura: 403 e nada gravado", async () => {
    suporteBloqueia = true;
    const { POST } = await import("./route");
    expect((await POST(req("/api/v1/units", json({ name: "X" })))).status).toBe(403);
    expect(consultas).toHaveLength(0);
  });

  it("nome vazio ou acima de 60 caracteres: 422, e nada gravado", async () => {
    const { POST } = await import("./route");
    expect((await POST(req("/api/v1/units", json({ name: "   " })))).status).toBe(422);
    expect((await POST(req("/api/v1/units", json({ name: "x".repeat(61) })))).status).toBe(422);
    expect(doBanco("organization_units", "insert")).toHaveLength(0);
  });

  it("nome repetido (índice único): 409 unit_name_taken, sem auditar", async () => {
    erroDoInsert = { code: "23505", message: "uq_organization_units_org_name" };
    const { POST } = await import("./route");
    const r = await POST(req("/api/v1/units", json({ name: "Conesul PI" })));
    expect(r.status).toBe(409);
    expect((await corpoDe(r)).error?.code).toBe("unit_name_taken");
    expect(auditadas).toHaveLength(0);
  });
});

describe("PATCH /units/[id]", () => {
  it("o admin renomeia, só dentro da própria organização, e a ação é auditada", async () => {
    const { PATCH } = await import("./[id]/route");
    const r = await PATCH(req(`/api/v1/units/${UNIDADE}`, json({ name: "Conesul" }, "PATCH")), params(UNIDADE));
    expect(r.status).toBe(200);
    const up = doBanco("organization_units", "update")[0];
    expect(up?.filtros).toContainEqual(["eq", "organization_id", ORG]);
    expect(up?.filtros).toContainEqual(["eq", "id", UNIDADE]);
    expect(auditadas[0]).toMatchObject({ action: "unit.updated", resourceId: UNIDADE });
  });

  it("unidade que não existe: 404; id que não é uuid: 404 sem tocar no banco", async () => {
    const { PATCH } = await import("./[id]/route");
    unidadeExiste = false;
    expect((await PATCH(req(`/api/v1/units/${UNIDADE}`, json({ name: "X" }, "PATCH")), params(UNIDADE))).status).toBe(404);
    consultas.length = 0;
    expect((await PATCH(req("/api/v1/units/abc", json({ name: "X" }, "PATCH")), params("abc"))).status).toBe(404);
    expect(consultas).toHaveLength(0);
  });

  it("manager recebe 403", async () => {
    papel = "manager";
    const { PATCH } = await import("./[id]/route");
    expect((await PATCH(req(`/api/v1/units/${UNIDADE}`, json({ name: "X" }, "PATCH")), params(UNIDADE))).status).toBe(403);
  });
});

describe("DELETE /units/[id]", () => {
  it("unidade vazia: apaga, responde 204 e audita", async () => {
    const { DELETE } = await import("./[id]/route");
    const r = await DELETE(req(`/api/v1/units/${UNIDADE}`, { method: "DELETE" }), params(UNIDADE));
    expect(r.status).toBe(204);
    expect(doBanco("organization_units", "delete")).toHaveLength(1);
    expect(auditadas[0]).toMatchObject({ action: "unit.deleted", resourceId: UNIDADE });
  });

  it("unidade COM departamento: 409 unit_not_empty com a contagem, e NADA é apagado nem auditado", async () => {
    departamentosNaUnidade = 3;
    const { DELETE } = await import("./[id]/route");
    const r = await DELETE(req(`/api/v1/units/${UNIDADE}`, { method: "DELETE" }), params(UNIDADE));
    expect(r.status).toBe(409);
    const corpo = await corpoDe(r);
    expect(corpo.error?.code).toBe("unit_not_empty");
    expect(corpo.error?.details).toEqual({ department_count: 3 });
    expect(doBanco("organization_units", "delete")).toHaveLength(0);
    expect(auditadas).toHaveLength(0);
  });

  it("corrida: um departamento chega depois da contagem e a FK recusa (23503): 409, nunca 500", async () => {
    erroDoDelete = { code: "23503", message: "departments_unit_fk" };
    const { DELETE } = await import("./[id]/route");
    const r = await DELETE(req(`/api/v1/units/${UNIDADE}`, { method: "DELETE" }), params(UNIDADE));
    expect(r.status).toBe(409);
    expect((await corpoDe(r)).error?.code).toBe("unit_not_empty");
    expect(auditadas).toHaveLength(0);
  });

  it("unidade que não existe: 404; manager: 403; suporte somente leitura: 403", async () => {
    const { DELETE } = await import("./[id]/route");
    unidadeExiste = false;
    expect((await DELETE(req(`/api/v1/units/${UNIDADE}`, { method: "DELETE" }), params(UNIDADE))).status).toBe(404);
    unidadeExiste = true;
    papel = "manager";
    expect((await DELETE(req(`/api/v1/units/${UNIDADE}`, { method: "DELETE" }), params(UNIDADE))).status).toBe(403);
    papel = "admin";
    suporteBloqueia = true;
    expect((await DELETE(req(`/api/v1/units/${UNIDADE}`, { method: "DELETE" }), params(UNIDADE))).status).toBe(403);
  });
});
