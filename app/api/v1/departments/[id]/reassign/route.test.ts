/**
 * `POST /departments/[id]/reassign` (PRD-01 / #67, T5c-1): a volta de conversas a outro setor, ou a "sem setor", é um ato
 * EXPLÍCITO do admin (N1, RF-13) — apagar um setor nunca devolve conversa a "sem setor" em silêncio. Papel, suporte somente
 * leitura, validação do corpo, filtro de organização no destino e no `update`, e o audit com a contagem.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "22222222-2222-4222-8222-222222222222";
const USER = "11111111-1111-4111-8111-111111111111";
const ORIGEM = "55555555-5555-4555-8555-555555555555";
const DESTINO = "66666666-6666-4666-8666-666666666666";

interface Consulta {
  tabela: string;
  operacao: string;
  filtros: Array<[string, string, unknown]>;
  linha?: Record<string, unknown>;
  opcoes?: Record<string, unknown>;
}

const consultas: Consulta[] = [];
const auditadas: Array<Record<string, unknown>> = [];
let papel = "admin";
let suporteBloqueia = false;
let origemExiste = true;
let destinoExiste = true;
let movidas = 4;
let erroDoUpdate: { code: string; message: string } | null = null;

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

function clienteFalso() {
  return {
    from(tabela: string) {
      const consulta: Consulta = { tabela, operacao: "select", filtros: [] };
      consultas.push(consulta);
      const resposta = () => {
        if (tabela === "departments") {
          const id = consulta.filtros.find(([, coluna]) => coluna === "id")?.[2];
          const existe = id === DESTINO ? destinoExiste : origemExiste;
          return { data: existe ? [{ id, name: "Setor" }] : [], error: null };
        }
        if (tabela === "conversations" && consulta.operacao === "update") {
          return erroDoUpdate ? { data: null, error: erroDoUpdate, count: null } : { data: null, error: null, count: movidas };
        }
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
                return { ...r, data: (r.data as unknown[] | null)?.[0] ?? null };
              };
            }
            return (a: unknown, b: unknown) => {
              if (["insert", "update", "delete"].includes(metodo)) {
                consulta.operacao = metodo;
                consulta.linha = a as Record<string, unknown>;
                consulta.opcoes = b as Record<string, unknown> | undefined;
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

type InitDaRequisicao = ConstructorParameters<typeof NextRequest>[1];
const post = (corpo: unknown): NextRequest =>
  new NextRequest(`http://localhost/api/v1/departments/${ORIGEM}/reassign`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
  } as NonNullable<InitDaRequisicao>);
const ctx = (id = ORIGEM) => ({ params: Promise.resolve({ id }) });
const corpoDe = async (r: Response) =>
  (await r.json()) as { data?: { moved: number; to_department_id: string | null }; error?: { code: string } };
const doBanco = (tabela: string, operacao: string) => consultas.filter((c) => c.tabela === tabela && c.operacao === operacao);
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
  origemExiste = true;
  destinoExiste = true;
  movidas = 4;
  erroDoUpdate = null;
});

describe("POST /departments/[id]/reassign", () => {
  it("move as conversas do setor para outro setor da MESMA organização, e audita com a contagem", async () => {
    const { POST } = await import("./route");
    const r = await POST(post({ to_department_id: DESTINO }), ctx());
    expect(r.status).toBe(200);
    expect((await corpoDe(r)).data).toEqual({ moved: 4, to_department_id: DESTINO });

    const update = primeira("conversations", "update");
    expect(update.linha).toEqual({ department_id: DESTINO });
    expect(update.filtros).toContainEqual(["eq", "organization_id", ORG]);
    expect(update.filtros).toContainEqual(["eq", "department_id", ORIGEM]);
    expect(update.opcoes).toMatchObject({ count: "exact" });
    expect(auditadas.at(-1)).toMatchObject({
      action: "department.conversations_reassigned",
      actorUserId: USER,
      organizationId: ORG,
      resourceType: "department",
      resourceId: ORIGEM,
      metadata: { from_department_id: ORIGEM, to_department_id: DESTINO, conversations: 4 },
    });
  });

  it("`sem_setor: true` devolve as conversas a 'sem setor' (department_id nulo), por ato explícito", async () => {
    const { POST } = await import("./route");
    const r = await POST(post({ sem_setor: true }), ctx());
    expect(r.status).toBe(200);
    expect((await corpoDe(r)).data).toEqual({ moved: 4, to_department_id: null });
    expect(primeira("conversations", "update").linha).toEqual({ department_id: null });
    expect(auditadas.at(-1)).toMatchObject({ metadata: { to_department_id: null, conversations: 4 } });
    // Sem destino a conferir: nenhuma consulta ao setor de destino além do de origem.
    expect(doBanco("departments", "select")).toHaveLength(1);
  });

  it("o destino é conferido NA ORGANIZAÇÃO: setor que não existe nela (ou é de outra) → 422, e nada é movido", async () => {
    destinoExiste = false;
    const { POST } = await import("./route");
    const r = await POST(post({ to_department_id: DESTINO }), ctx());
    expect(r.status).toBe(422);
    const destino = doBanco("departments", "select").find((c) => c.filtros.some(([, col, v]) => col === "id" && v === DESTINO));
    expect(destino?.filtros).toContainEqual(["eq", "organization_id", ORG]);
    expect(doBanco("conversations", "update")).toHaveLength(0);
    expect(auditadas).toHaveLength(0);
  });

  it("destino igual à origem: 422, e nada é movido", async () => {
    const { POST } = await import("./route");
    expect((await POST(post({ to_department_id: ORIGEM }), ctx())).status).toBe(422);
    expect(doBanco("conversations", "update")).toHaveLength(0);
  });

  it("corpo sem destino, com os dois, ou com id que não é uuid: 422, e nada é movido", async () => {
    const { POST } = await import("./route");
    for (const corpo of [{}, { to_department_id: DESTINO, sem_setor: true }, { to_department_id: "x" }, { sem_setor: false }]) {
      expect((await POST(post(corpo), ctx())).status, JSON.stringify(corpo)).toBe(422);
    }
    expect(doBanco("conversations", "update")).toHaveLength(0);
  });

  it("setor de origem que não existe (ou é de outra organização): 404; id que não é uuid: 404 sem tocar no banco", async () => {
    const { POST } = await import("./route");
    origemExiste = false;
    expect((await POST(post({ sem_setor: true }), ctx())).status).toBe(404);
    expect(doBanco("conversations", "update")).toHaveLength(0);
    consultas.length = 0;
    expect((await POST(post({ sem_setor: true }), ctx("nao-e-uuid"))).status).toBe(404);
    expect(consultas).toHaveLength(0);
  });

  it("manager e agent recebem 403 e nada é movido (reatribuir é do admin); suporte somente leitura também", async () => {
    const { POST } = await import("./route");
    for (const p of ["manager", "agent", "viewer"]) {
      papel = p;
      expect((await POST(post({ sem_setor: true }), ctx())).status).toBe(403);
    }
    papel = "admin";
    suporteBloqueia = true;
    expect((await POST(post({ sem_setor: true }), ctx())).status).toBe(403);
    expect(doBanco("conversations", "update")).toHaveLength(0);
    expect(auditadas).toHaveLength(0);
  });

  it("setor sem conversas: 200 com `moved: 0`, e o ato é auditado do mesmo jeito", async () => {
    movidas = 0;
    const { POST } = await import("./route");
    const r = await POST(post({ to_department_id: DESTINO }), ctx());
    expect(r.status).toBe(200);
    expect((await corpoDe(r)).data?.moved).toBe(0);
    expect(auditadas.at(-1)).toMatchObject({ metadata: { conversations: 0 } });
  });

  it("erro do banco no update: 500, e NADA é auditado (não se registra o que não aconteceu)", async () => {
    erroDoUpdate = { code: "XX000", message: "falhou" };
    const { POST } = await import("./route");
    expect((await POST(post({ to_department_id: DESTINO }), ctx())).status).toBe(500);
    expect(auditadas).toHaveLength(0);
  });
});
