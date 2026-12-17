/**
 * `/api/v1/settings/api-tokens` com ALCANCE POR DEPARTAMENTO (PRD-01 / #67, T3.6, T5). O que está sob prova:
 *  1. omitido, o token nasce `departments` e vazio (RF-2): "empresa inteira" nunca vem por omissão;
 *  2. a criação vai por `fn_criar_api_token` com o client ADMIN; a SESSÃO nunca escreve `api_tokens` (ela não tem
 *     grant em `department_scope`), e organização e `created_by` vêm do cookie/usuário, não do corpo;
 *  3. setor de outra organização → 422 antes de criar, e a FK da função é a segunda trava;
 *  4. o audit leva o alcance (RF-9); o GET devolve o alcance e os setores, e falha FECHADO se não os leu.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "22222222-2222-4222-8222-222222222222";
const OUTRA_ORG = "99999999-9999-4999-8999-999999999999";
const USER = "11111111-1111-4111-8111-111111111111";
const SETOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SETOR_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SETOR_ALHEIO = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const TOKEN_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

interface ChamadaRpc {
  nome: string;
  args: Record<string, unknown>;
}

const rpcs: ChamadaRpc[] = [];
const auditadas: Array<Record<string, unknown>> = [];
const filtrosDeSetores: Array<[string, unknown]> = [];
let adminCriado = 0;
let escritasDaSessao = 0;
let papel = "admin";
let suporteBloqueia = false;
/** Setores que existem NA organização da sessão. */
let setoresDaOrg: string[] = [SETOR_A, SETOR_B];
let erroDaRpc: { code: string; message: string } | null = null;
let erroDeSetores = false;
let erroDeLeituraDoToken = false;
let erroDeVinculos = false;
let tokensDaSessao: Array<Record<string, unknown>> = [];
let vinculosDaSessao: Array<{ api_token_id: string; department_id: string }> = [];

const ORDEM = ["viewer", "agent", "manager", "admin"];

vi.mock("@/lib/audit", () => ({
  audit: vi.fn(async (e: Record<string, unknown>) => {
    auditadas.push(e);
  }),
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
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => clienteDaSessao() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    adminCriado += 1;
    return clienteAdmin();
  },
}));

function clienteDaSessao() {
  return {
    from(tabela: string) {
      if (tabela === "api_tokens") {
        return {
          select: () => ({
            eq: () => ({ order: async () => ({ data: tokensDaSessao, error: null }) }),
          }),
          insert: () => {
            escritasDaSessao += 1;
            throw new Error("a sessão não escreve api_tokens");
          },
          update: () => {
            escritasDaSessao += 1;
            throw new Error("a sessão não escreve api_tokens");
          },
        };
      }
      if (tabela === "api_token_departments") {
        return {
          select: () => ({
            eq: async () =>
              erroDeVinculos
                ? { data: null, error: { message: "detalhe interno do banco" } }
                : { data: vinculosDaSessao, error: null },
          }),
          insert: () => {
            escritasDaSessao += 1;
            throw new Error("a sessão não escreve vínculos");
          },
        };
      }
      throw new Error(`tabela inesperada na sessão: ${tabela}`);
    },
  };
}

function clienteAdmin() {
  return {
    from(tabela: string) {
      if (tabela === "departments") {
        return {
          select: () => ({
            eq(coluna: string, valor: unknown) {
              filtrosDeSetores.push([coluna, valor]);
              return {
                in: async (_c: string, ids: string[]) =>
                  erroDeSetores
                    ? { data: null, error: { message: "detalhe interno do banco" } }
                    : { data: ids.filter((id) => setoresDaOrg.includes(id)).map((id) => ({ id })), error: null },
              };
            },
          }),
        };
      }
      if (tabela === "api_tokens") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: async () =>
                  erroDeLeituraDoToken
                    ? { data: null, error: { message: "detalhe interno do banco" } }
                    : {
                        data: {
                          id: TOKEN_ID,
                          name: "ci",
                          prefix: "dsk_x",
                          scopes: ["mcp:read"],
                          last_used_at: null,
                          expires_at: null,
                          revoked_at: null,
                          created_at: "2026-12-04T00:00:00Z",
                          department_scope: (rpcs.at(-1)?.args.p_department_scope as string) ?? "departments",
                        },
                        error: null,
                      },
              }),
            }),
          }),
        };
      }
      throw new Error(`tabela inesperada no admin: ${tabela}`);
    },
    rpc: async (nome: string, args: Record<string, unknown>) => {
      rpcs.push({ nome, args });
      return erroDaRpc ? { data: null, error: erroDaRpc } : { data: TOKEN_ID, error: null };
    },
  };
}

const URL_ = "http://localhost/api/v1/settings/api-tokens";
const get = () => new NextRequest(URL_);
const post = (corpo: unknown) =>
  new NextRequest(URL_, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
const BASE = { name: "integração do ERP", scopes: ["mcp:read"] };
interface Corpo {
  data?: Record<string, unknown> & { plaintext?: string };
  error?: { code: string; message: string; details?: unknown };
}
const corpoDe = async (r: Response) => (await r.json()) as Corpo;

beforeEach(() => {
  rpcs.length = 0;
  auditadas.length = 0;
  filtrosDeSetores.length = 0;
  adminCriado = 0;
  escritasDaSessao = 0;
  papel = "admin";
  suporteBloqueia = false;
  setoresDaOrg = [SETOR_A, SETOR_B];
  erroDaRpc = null;
  erroDeSetores = false;
  erroDeLeituraDoToken = false;
  erroDeVinculos = false;
  tokensDaSessao = [];
  vinculosDaSessao = [];
});

describe("POST: o alcance na criação", () => {
  it("sem dizer o alcance, o token nasce `departments` e VAZIO (RF-2): empresa inteira nunca vem por omissão", async () => {
    const { POST } = await import("./route");
    const r = await POST(post(BASE));
    expect(r.status).toBe(201);
    expect(rpcs).toHaveLength(1);
    expect(rpcs[0]!.nome).toBe("fn_criar_api_token");
    expect(rpcs[0]!.args).toMatchObject({ p_department_scope: "departments", p_department_ids: [] });
    const { data } = await corpoDe(r);
    expect(data).toMatchObject({ department_scope: "departments", department_ids: [] });
  });

  it("`organization` só quando pedido, e então sem setor nenhum", async () => {
    const { POST } = await import("./route");
    const r = await POST(post({ ...BASE, department_scope: "organization" }));
    expect(r.status).toBe(201);
    expect(rpcs[0]!.args).toMatchObject({ p_department_scope: "organization", p_department_ids: [] });
    expect((await corpoDe(r)).data).toMatchObject({ department_scope: "organization" });
  });

  it("`departments` com setores: leva os setores, sem repetição", async () => {
    const { POST } = await import("./route");
    const r = await POST(post({ ...BASE, department_scope: "departments", department_ids: [SETOR_A, SETOR_B, SETOR_A] }));
    expect(r.status).toBe(201);
    expect(rpcs[0]!.args.p_department_ids).toEqual([SETOR_A, SETOR_B]);
    expect((await corpoDe(r)).data?.department_ids).toEqual([SETOR_A, SETOR_B]);
  });

  it("setores sem dizer o alcance valem como `departments`", async () => {
    const { POST } = await import("./route");
    await POST(post({ ...BASE, department_ids: [SETOR_A] }));
    expect(rpcs[0]!.args).toMatchObject({ p_department_scope: "departments", p_department_ids: [SETOR_A] });
  });

  it("empresa inteira COM setor é recusada (422) e nada é criado", async () => {
    const { POST } = await import("./route");
    const r = await POST(post({ ...BASE, department_scope: "organization", department_ids: [SETOR_A] }));
    expect(r.status).toBe(422);
    expect(rpcs).toHaveLength(0);
    expect(auditadas).toHaveLength(0);
  });

  it("alcance fora do vocabulário e setor que não é uuid: 422", async () => {
    const { POST } = await import("./route");
    expect((await POST(post({ ...BASE, department_scope: "tudo" }))).status).toBe(422);
    expect((await POST(post({ ...BASE, department_ids: ["nao-e-uuid"] }))).status).toBe(422);
    expect(rpcs).toHaveLength(0);
  });
});

describe("POST: setor de outra organização", () => {
  it("setor que não é da organização → 422, ANTES de criar; nada de token, nada de audit", async () => {
    const { POST } = await import("./route");
    const r = await POST(post({ ...BASE, department_ids: [SETOR_A, SETOR_ALHEIO] }));
    expect(r.status).toBe(422);
    const { error } = await corpoDe(r);
    expect(error?.code).toBe("validation_failed");
    expect(error?.details).toEqual({ department_ids: [SETOR_ALHEIO] });
    expect(rpcs).toHaveLength(0);
    expect(auditadas).toHaveLength(0);
  });

  it("a conferência dos setores filtra a organização da SESSÃO", async () => {
    const { POST } = await import("./route");
    await POST(post({ ...BASE, department_ids: [SETOR_A] }));
    expect(filtrosDeSetores).toEqual([["organization_id", ORG]]);
  });

  it("a FK da função é a segunda trava: violação de FK ou 22023 vira 422, não 500", async () => {
    const { POST } = await import("./route");
    for (const code of ["23503", "22023"]) {
      erroDaRpc = { code, message: "detalhe interno do banco" };
      const r = await POST(post({ ...BASE, department_ids: [SETOR_A] }));
      expect(r.status, code).toBe(422);
      expect(await r.text()).not.toContain("detalhe interno");
    }
    expect(auditadas).toHaveLength(0);
  });
});

describe("POST: escopos de lista fechada (P1c do piloto)", () => {
  it.each([["crm:read"], ["role:ai_operator"], ["actor:ai_agent"], ["qualquer coisa"]])(
    "escopo `%s` é recusado com 422, sem criar nada",
    async (escopo) => {
      const { POST } = await import("./route");
      const r = await POST(post({ ...BASE, scopes: ["mcp:read", escopo] }));
      expect(r.status).toBe(422);
      expect(rpcs).toHaveLength(0);
    },
  );

  it("dois papéis no mesmo token são recusados (nada vira `agent` em silêncio)", async () => {
    const { POST } = await import("./route");
    const r = await POST(post({ ...BASE, scopes: ["role:agent", "role:admin"] }));
    expect(r.status).toBe(422);
    expect(rpcs).toHaveLength(0);
  });

  it("a função recusando por não ser admin (42501) responde 403; escopo recusado por ela, 422", async () => {
    const { POST } = await import("./route");
    erroDaRpc = { code: "42501", message: "só o administrador da organização cria token" };
    expect((await POST(post(BASE))).status).toBe(403);
    erroDaRpc = { code: "22023", message: "escopo desconhecido" };
    expect((await POST(post(BASE))).status).toBe(422);
  });
});

describe("POST: quem escreve e de onde vêm os dados", () => {
  it("organização e `created_by` vêm do cookie e do usuário; o corpo não os troca", async () => {
    const { POST } = await import("./route");
    await POST(post({ ...BASE, organization_id: OUTRA_ORG, created_by: "00000000-0000-4000-8000-000000000000" }));
    expect(rpcs[0]!.args).toMatchObject({ p_organization_id: ORG, p_created_by: USER });
  });

  it("a SESSÃO nunca escreve: criar passa só pelo client admin e pela função", async () => {
    const { POST } = await import("./route");
    await POST(post({ ...BASE, department_ids: [SETOR_A] }));
    expect(escritasDaSessao).toBe(0);
    expect(adminCriado).toBe(1);
  });

  it("o texto do token só aparece na resposta; a função recebe o hash, nunca o texto", async () => {
    const { POST } = await import("./route");
    const r = await POST(post(BASE));
    const { data } = await corpoDe(r);
    expect(data?.plaintext).toMatch(/^dsk_[0-9a-f]{8}_/);
    expect(JSON.stringify(rpcs[0]!.args)).not.toContain(data!.plaintext as string);
    expect(rpcs[0]!.args.p_token_hash).toMatch(/^\\x[0-9a-f]{64}$/);
  });

  it("só o admin cria, e o suporte em leitura é barrado: o client admin nem é criado", async () => {
    const { POST } = await import("./route");
    for (const p of ["manager", "agent", "viewer"]) {
      papel = p;
      expect((await POST(post(BASE))).status, p).toBe(403);
    }
    papel = "admin";
    suporteBloqueia = true;
    expect((await POST(post(BASE))).status).toBe(403);
    expect(adminCriado).toBe(0);
    expect(rpcs).toHaveLength(0);
  });
});

describe("POST: audit e falhas", () => {
  it("o audit leva o alcance e os setores (RF-9)", async () => {
    const { POST } = await import("./route");
    await POST(post({ ...BASE, department_ids: [SETOR_B] }));
    expect(auditadas).toHaveLength(1);
    expect(auditadas[0]).toMatchObject({
      action: "token.created",
      organizationId: ORG,
      resourceId: TOKEN_ID,
      metadata: { department_scope: "departments", department_ids: [SETOR_B] },
    });
  });

  it("erro do banco na função ou na conferência dos setores: 500 genérico e SEM audit (nada foi criado)", async () => {
    const { POST } = await import("./route");
    erroDaRpc = { code: "XX000", message: "detalhe interno do banco" };
    let r = await POST(post(BASE));
    expect(r.status).toBe(500);
    expect(await r.text()).not.toContain("detalhe interno");
    erroDaRpc = null;
    erroDeSetores = true;
    r = await POST(post({ ...BASE, department_ids: [SETOR_A] }));
    expect(r.status).toBe(500);
    expect(await r.text()).not.toContain("detalhe interno");
    expect(auditadas).toHaveLength(0);
  });

  it("se a RELEITURA do token falha, o token JÁ foi criado: a resposta é 500 genérico, mas o audit `token.created` existe", async () => {
    const { POST } = await import("./route");
    erroDeLeituraDoToken = true;
    const r = await POST(post(BASE));
    expect(r.status).toBe(500);
    expect(await r.text()).not.toContain("detalhe interno");
    expect(auditadas).toHaveLength(1);
    expect(auditadas[0]).toMatchObject({ action: "token.created", organizationId: ORG, resourceId: TOKEN_ID });
  });
});

describe("GET", () => {
  it("devolve o alcance e os setores de cada token; `organization` vem com lista vazia", async () => {
    const { GET } = await import("./route");
    tokensDaSessao = [
      { id: "t1", name: "restrito", department_scope: "departments" },
      { id: "t2", name: "empresa", department_scope: "organization" },
      { id: "t3", name: "sem setor", department_scope: "departments" },
    ];
    vinculosDaSessao = [
      { api_token_id: "t1", department_id: SETOR_A },
      { api_token_id: "t1", department_id: SETOR_B },
    ];
    const r = await GET(get());
    expect(r.status).toBe(200);
    const lista = (await r.json()).data as Array<Record<string, unknown>>;
    expect(lista).toEqual([
      { id: "t1", name: "restrito", department_scope: "departments", department_ids: [SETOR_A, SETOR_B] },
      { id: "t2", name: "empresa", department_scope: "organization", department_ids: [] },
      { id: "t3", name: "sem setor", department_scope: "departments", department_ids: [] },
    ]);
  });

  it("falha FECHADO: se os setores não foram lidos, não devolve token algum (um restrito não vira 'sem setor')", async () => {
    const { GET } = await import("./route");
    tokensDaSessao = [{ id: "t1", name: "restrito", department_scope: "departments" }];
    erroDeVinculos = true;
    const r = await GET(get());
    expect(r.status).toBe(500);
    expect(await r.text()).not.toContain("detalhe interno");
  });

  it("só o admin lê: manager, agent e viewer recebem 403", async () => {
    const { GET } = await import("./route");
    for (const p of ["manager", "agent", "viewer"]) {
      papel = p;
      expect((await GET(get())).status, p).toBe(403);
    }
  });
});
