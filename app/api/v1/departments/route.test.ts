/**
 * Rotas de departamentos (PRD-01 / #67, T5a): papel, suporte somente leitura, nome (validação e unicidade),
 * filtro de organização, `Idempotency-Key`, e o apagar que recusa um setor com conversas (N1, RF-13).
 * O isolamento entre organizações e as policies sob RLS são medidos no banco, em
 * `tests/invariants/departamentos-estrutura.test.ts`.
 */
import { createHash } from "node:crypto";

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { logger } from "@/lib/logger";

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
/** Se definido, só as PRIMEIRAS N tentativas de `delete` falham (o resto passa): a conversa que saiu no meio. */
let erroDoDeleteVezes: number | null = null;
let erroDoDeleteNaRepeticao: { code: string; message: string } | null = null;
let erroDaLista: { code: string; message: string } | null = null;
let erroDaChave: { code: string; message: string } | null = null;
let setorExiste = true;
let conversasNoSetor = 0;
/** O que a contagem de conversas devolve DEPOIS de o `delete` falhar (a corrida: uma conversa chegou no meio). */
let conversasDepoisDoErro: number | null = null;
let membrosNoSetor = 2;
let linhasDaLista = 1;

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
// P1d-3: o recibo de `Idempotency-Key` é lido e gravado pelo cliente de SERVIÇO (a sessão não alcança a tabela). O mesmo falso
// serve aos dois, e as consultas à tabela continuam registradas em `consultas`.
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => clienteFalso() }));

const setor = { id: SETOR, organization_id: ORG, name: "Comercial", created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z" };

function clienteFalso() {
  return {
    from(tabela: string) {
      const consulta: Consulta = { tabela, operacao: "select", filtros: [] };
      consultas.push(consulta);
      const resposta = () => {
        if (consulta.operacao === "insert" && tabela === "idempotency_keys") {
          return erroDaChave ? { data: null, error: erroDaChave } : { data: null, error: null };
        }
        if (consulta.operacao === "insert" && erroDoInsert) return { data: null, error: erroDoInsert };
        if (consulta.operacao === "update" && erroDoUpdate) return { data: null, error: erroDoUpdate };
        if (consulta.operacao === "delete" && erroDoDelete) {
          const tentativas = consultas.filter((c) => c.tabela === "departments" && c.operacao === "delete").length;
          if (tentativas > 1 && erroDoDeleteNaRepeticao) return { data: null, error: erroDoDeleteNaRepeticao };
          if (erroDoDeleteVezes === null || tentativas <= erroDoDeleteVezes) return { data: null, error: erroDoDelete };
        }
        if (tabela === "departments") {
          if (consulta.operacao === "select" && consulta.limite && erroDaLista) return { data: null, error: erroDaLista };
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
                return { ...r, data: tabela === "idempotency_keys" ? proximaLeituraDaChave() : (r.data?.[0] ?? null) };
              };
            }
            return (a: unknown, b: unknown) => {
              if (["insert", "update", "delete"].includes(metodo)) {
                consulta.operacao = metodo;
                consulta.linha = a as Record<string, unknown>;
              }
              if (metodo === "limit") consulta.limite = a as number;
              if (["eq", "is", "in", "gt"].includes(metodo)) consulta.filtros.push([metodo, a as string, b]);
              return cadeia;
            };
          },
        },
      );
      return cadeia;
    },
  };
}

/** O que a busca da chave devolve, uma leitura por vez; a última se repete. Duas posições simulam a corrida. */
let leiturasDaChave: Array<Record<string, unknown> | null> = [];
function proximaLeituraDaChave(): Record<string, unknown> | null {
  return leiturasDaChave.length > 1 ? (leiturasDaChave.shift() ?? null) : (leiturasDaChave[0] ?? null);
}
/** O hash que a rota grava na coluna `bytea`: `\x` + sha256 do corpo validado. */
const hashDe = (corpo: unknown) => `\\x${createHash("sha256").update(JSON.stringify(corpo)).digest("hex")}`;
const chaveGuardada = (corpo: unknown, resposta: unknown = setor) => ({
  request_hash: hashDe(corpo),
  response_body: resposta,
  status_code: 201,
});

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
  leiturasDaChave = [];
  erroDoDeleteVezes = null;
  erroDoDeleteNaRepeticao = null;
  erroDaLista = null;
  erroDaChave = null;
  vi.mocked(logger.error).mockClear();
  vi.mocked(logger.warn).mockClear();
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

  it("Idempotency-Key repetida com o MESMO corpo devolve a resposta guardada com `Idempotent-Replay`, e NÃO grava de novo", async () => {
    leiturasDaChave = [chaveGuardada({ name: "Comercial" })];
    const { POST } = await import("./route");
    const r = await POST(req("/api/v1/departments", json({ name: "Comercial" }, { "Idempotency-Key": "chave-1" })));
    expect(r.status).toBe(200);
    expect(r.headers.get("Idempotent-Replay")).toBe("true");
    expect(doBanco("departments", "insert")).toHaveLength(0);
    expect(auditadas).toHaveLength(0);
  });

  it("a MESMA chave com OUTRO corpo é recusada (409 idempotency_conflict), e nada é gravado", async () => {
    leiturasDaChave = [chaveGuardada({ name: "Comercial" })];
    const { POST } = await import("./route");
    const r = await POST(req("/api/v1/departments", json({ name: "Suporte" }, { "Idempotency-Key": "chave-1" })));
    expect(r.status).toBe(409);
    expect((await corpoDe(r)).error?.code).toBe("idempotency_conflict");
    expect(doBanco("departments", "insert")).toHaveLength(0);
    expect(auditadas).toHaveLength(0);
  });

  it("a busca da chave só considera linhas que NÃO venceram (`expires_at > agora`): uma chave de mais de 24 h não reproduz", async () => {
    const { POST } = await import("./route");
    await POST(req("/api/v1/departments", json({ name: "Comercial" }, { "Idempotency-Key": "chave-1" })));
    const busca = doBanco("idempotency_keys", "select")[0];
    expect(busca?.filtros.some(([tipo, coluna]) => tipo === "gt" && coluna === "expires_at")).toBe(true);
    expect(busca?.filtros).toContainEqual(["eq", "organization_id", ORG]);
    expect(busca?.filtros).toContainEqual(["eq", "endpoint", "/api/v1/departments"]);
  });

  it("o recibo é DE QUEM criou: a leitura filtra por `created_by` e a gravação o leva (P1d-3)", async () => {
    const { POST } = await import("./route");
    await POST(req("/api/v1/departments", json({ name: "Comercial" }, { "Idempotency-Key": "chave-4" })));
    const busca = doBanco("idempotency_keys", "select")[0];
    expect(busca?.filtros).toContainEqual(["eq", "created_by", USER]);
    expect(busca?.filtros).toContainEqual(["eq", "organization_id", ORG]);
    expect(primeira("idempotency_keys", "insert").linha).toMatchObject({ created_by: USER, organization_id: ORG });
  });

  it("com Idempotency-Key nova, grava e guarda o HASH do corpo (bytea em hexadecimal) e a resposta para a próxima", async () => {
    const { POST } = await import("./route");
    const r = await POST(req("/api/v1/departments", json({ name: "Comercial" }, { "Idempotency-Key": "chave-2" })));
    expect(r.status).toBe(201);
    expect(r.headers.get("Idempotent-Replay")).toBeNull();
    const guardada = primeira("idempotency_keys", "insert").linha;
    expect(guardada).toMatchObject({ organization_id: ORG, key: "chave-2", endpoint: "/api/v1/departments", status_code: 201 });
    expect(guardada?.request_hash).toBe(hashDe({ name: "Comercial" }));
  });

  it("corrida: duas requisições com a mesma chave. A segunda esbarra no nome repetido e REPRODUZ a resposta da primeira, em vez de 409", async () => {
    erroDoInsert = { code: "23505", message: "duplicate key value violates unique constraint uq_departments_org_name" };
    leiturasDaChave = [null, chaveGuardada({ name: "Comercial" })];
    const { POST } = await import("./route");
    const r = await POST(req("/api/v1/departments", json({ name: "Comercial" }, { "Idempotency-Key": "chave-3" })));
    expect(r.status).toBe(200);
    expect(r.headers.get("Idempotent-Replay")).toBe("true");
    expect(auditadas).toHaveLength(0);
  });

  it("corrida, mas SEM chave guardada ainda: o nome repetido segue sendo 409 department_name_taken", async () => {
    erroDoInsert = { code: "23505", message: "duplicate key" };
    leiturasDaChave = [null, null];
    const { POST } = await import("./route");
    const r = await POST(req("/api/v1/departments", json({ name: "Comercial" }, { "Idempotency-Key": "chave-3" })));
    expect(r.status).toBe(409);
    expect((await corpoDe(r)).error?.code).toBe("department_name_taken");
  });

  it("a chave já gravada por outra requisição (23505 no insert da chave): relê e reproduz, em vez de falhar", async () => {
    erroDaChave = { code: "23505", message: "duplicate key value violates unique constraint idempotency_keys_organization_id_key_endpoint_key" };
    leiturasDaChave = [null, chaveGuardada({ name: "Comercial" })];
    const { POST } = await import("./route");
    const r = await POST(req("/api/v1/departments", json({ name: "Comercial" }, { "Idempotency-Key": "chave-4" })));
    expect(r.status).toBe(200);
    expect(r.headers.get("Idempotent-Replay")).toBe("true");
  });

  it("outro erro ao guardar a chave NÃO desfaz a criação: 201, com o aviso no log", async () => {
    erroDaChave = { code: "XX000", message: "falhou" };
    const { POST } = await import("./route");
    const r = await POST(req("/api/v1/departments", json({ name: "Comercial" }, { "Idempotency-Key": "chave-5" })));
    expect(r.status).toBe(201);
    expect(vi.mocked(logger.warn)).toHaveBeenCalled();
  });

  it("sem Idempotency-Key, a tabela de chaves nem é consultada", async () => {
    const { POST } = await import("./route");
    await POST(req("/api/v1/departments", json({ name: "Comercial" })));
    expect(consultas.some((c) => c.tabela === "idempotency_keys")).toBe(false);
  });
});

describe("erros do banco: a resposta é genérica e o detalhe vai só para o log", () => {
  const DETALHE = 'new row violates row-level security policy for table "departments"';

  it.each([
    ["listar", () => (erroDaLista = { code: "42501", message: DETALHE }), async () => (await import("./route")).GET(req("/api/v1/departments"))],
    ["criar", () => (erroDoInsert = { code: "42501", message: DETALHE }), async () => (await import("./route")).POST(req("/api/v1/departments", json({ name: "X" })))],
  ])("%s: 500 sem o texto do Postgres", async (_nome, quebrar, chamar) => {
    quebrar();
    const r = await chamar();
    expect(r.status).toBe(500);
    const texto = JSON.stringify(await r.json());
    expect(texto).not.toContain("row-level");
    expect(texto).not.toContain("departments");
    expect(vi.mocked(logger.error).mock.calls.some((c) => JSON.stringify(c).includes("row-level"))).toBe(true);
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

  it("liga o setor a uma unidade (unit_id), tira da unidade com null, e audita os campos mexidos (spec 263)", async () => {
    const { PATCH } = await import("./[id]/route");
    const UNIDADE = "66666666-6666-4666-8666-666666666666";
    expect((await PATCH(patch({ unit_id: UNIDADE }), ctx())).status).toBe(200);
    expect(primeira("departments", "update").linha).toEqual({ unit_id: UNIDADE });
    consultas.length = 0;
    expect((await PATCH(patch({ unit_id: null }), ctx())).status).toBe(200);
    expect(primeira("departments", "update").linha).toEqual({ unit_id: null });
    expect(auditadas.at(-1)).toMatchObject({ action: "department.updated", metadata: { fields: ["unit_id"] } });
  });

  it("corpo sem name nem unit_id: 422; unit_id que não é uuid: 422; unidade de outra organização (FK 23503): 422, nunca 500", async () => {
    const { PATCH } = await import("./[id]/route");
    expect((await PATCH(patch({}), ctx())).status).toBe(422);
    expect((await PATCH(patch({ unit_id: "abc" }), ctx())).status).toBe(422);
    erroDoUpdate = { code: "23503", message: "departments_unit_fk" };
    const r = await PATCH(patch({ unit_id: "66666666-6666-4666-8666-666666666666" }), ctx());
    expect(r.status).toBe(422);
    expect(vi.mocked(logger.error)).not.toHaveBeenCalled();
  });
});

describe("DELETE /departments/[id]", () => {
  const del = () => req(`/api/v1/departments/${SETOR}`, { method: "DELETE" });
  const ctx = () => ({ params: Promise.resolve({ id: SETOR }) });
  const ctxId = ctx;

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

  it("erro do banco no update/delete: 500 sem o texto do Postgres, com o detalhe no log", async () => {
    const DETALHE = 'permission denied for table "departments"';
    const { PATCH, DELETE } = await import("./[id]/route");
    erroDoUpdate = { code: "42501", message: DETALHE };
    const r1 = await PATCH(req(`/api/v1/departments/${SETOR}`, { ...json({ name: "Vendas" }), method: "PATCH" }), ctxId());
    expect(r1.status).toBe(500);
    expect(JSON.stringify(await r1.json())).not.toContain("permission denied");
    erroDoDelete = { code: "42501", message: DETALHE };
    const r2 = await DELETE(req(`/api/v1/departments/${SETOR}`, { method: "DELETE" }), ctxId());
    expect(r2.status).toBe(500);
    expect(JSON.stringify(await r2.json())).not.toContain("permission denied");
    expect(vi.mocked(logger.error).mock.calls.some((c) => JSON.stringify(c).includes("permission denied"))).toBe(true);
  });

  it("corrida que SE DESFEZ: o banco recusa (23503), mas a recontagem dá 0: tenta apagar de novo e consegue (204), em vez de 409 com zero", async () => {
    erroDoDelete = { code: "23503", message: 'violates foreign key constraint "conversations_department_fk"' };
    erroDoDeleteVezes = 1;
    conversasDepoisDoErro = 0;
    const { DELETE } = await import("./[id]/route");
    const r = await DELETE(req(`/api/v1/departments/${SETOR}`, { method: "DELETE" }), ctxId());
    expect(r.status).toBe(204);
    expect(doBanco("departments", "delete")).toHaveLength(2);
    expect(auditadas.at(-1)).toMatchObject({ action: "department.deleted" });
  });

  it("23503 com recontagem 0 que PERSISTE na segunda tentativa: 500, e NUNCA 409 com `conversation_count: 0`", async () => {
    erroDoDelete = { code: "23503", message: 'violates foreign key constraint "conversations_department_fk"' };
    conversasDepoisDoErro = 0;
    const { DELETE } = await import("./[id]/route");
    const r = await DELETE(req(`/api/v1/departments/${SETOR}`, { method: "DELETE" }), ctxId());
    expect(r.status).toBe(500);
    expect(auditadas).toHaveLength(0);
  });

  it("a repetição do delete é recusada pela FK do NÚMERO: 409 department_has_channels, não 500", async () => {
    erroDoDelete = { code: "23503", message: 'violates foreign key constraint "conversations_department_fk"' };
    erroDoDeleteNaRepeticao = { code: "23503", message: 'violates foreign key constraint "channel_sessions_department_fk"' };
    conversasDepoisDoErro = 0;
    const { DELETE } = await import("./[id]/route");
    const r = await DELETE(req(`/api/v1/departments/${SETOR}`, { method: "DELETE" }), ctxId());
    expect(r.status).toBe(409);
    expect(auditadas).toHaveLength(0);
  });

  it("funil ligado ao setor: a FK recusa e a resposta é 409 department_has_pipelines, não 500", async () => {
    erroDoDelete = { code: "23503", message: 'violates foreign key constraint "crm_pipelines_department_fk"' };
    const { DELETE } = await import("./[id]/route");
    const r = await DELETE(req(`/api/v1/departments/${SETOR}`, { method: "DELETE" }), ctxId());
    expect(r.status).toBe(409);
    expect((await corpoDe(r)).error?.code).toBe("department_has_pipelines");
    expect(auditadas).toHaveLength(0);
  });

  it("23503 de OUTRA constraint (que não é a das conversas) não vira `department_not_empty`: 500", async () => {
    erroDoDelete = { code: "23503", message: 'violates foreign key constraint "alguma_outra_fk"' };
    conversasDepoisDoErro = 4;
    const { DELETE } = await import("./[id]/route");
    const r = await DELETE(req(`/api/v1/departments/${SETOR}`, { method: "DELETE" }), ctxId());
    expect(r.status).toBe(500);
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
