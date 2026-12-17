/**
 * Rotas de empresas (#171): papel, suporte somente leitura, CNPJ, filtro de organização e o filtro dos
 * contatos mesclados. O isolamento e a visibilidade dos negócios sob RLS são medidos no banco, em
 * `tests/invariants/empresas-isolamento-e-papel.test.ts`.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "22222222-2222-4222-8222-222222222222";
const USER = "11111111-1111-4111-8111-111111111111";
const EMPRESA = "44444444-4444-4444-8444-444444444444";
const CONTATO = "33333333-3333-4333-8333-333333333333";

interface Consulta {
  tabela: string;
  operacao: string;
  filtros: Array<[string, string, unknown]>;
  linha?: Record<string, unknown>;
}

const consultas: Consulta[] = [];
const auditadas: Array<Record<string, unknown>> = [];
let papel = "agent";
let suporteBloqueia = false;
let erroDoInsert: { code: string; message: string } | null = null;
/** Quantos contatos e negócios a consulta devolve (o handler pede um a mais que o teto, para saber se há mais). */
let linhasVinculadas = 1;
/** A chave de idempotência guardada, se houver. */
let chaveGuardada: { request_hash: string; response_body: unknown } | null = null;
let erroDaLista: { code: string; message: string } | null = null;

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

const empresa = { id: EMPRESA, organization_id: ORG, name: "Padaria Sol", cnpj: "12345678000195" };

function clienteFalso() {
  return {
    from(tabela: string) {
      const consulta: Consulta = { tabela, operacao: "select", filtros: [] };
      consultas.push(consulta);
      const resposta = () => {
        if (consulta.operacao === "insert" && erroDoInsert) return { data: null, error: erroDoInsert };
        if (tabela === "crm_companies" && erroDaLista) return { data: null, error: erroDaLista };
        if (tabela === "crm_companies") return { data: [empresa], error: null, count: 1 };
        if (tabela === "contacts") {
          return { data: Array.from({ length: linhasVinculadas }, () => ({ id: CONTATO })), error: null, count: linhasVinculadas };
        }
        if (tabela === "crm_leads") {
          return { data: Array.from({ length: linhasVinculadas }, () => ({ id: "lead" })), error: null, count: linhasVinculadas };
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
                return { ...r, data: tabela === "idempotency_keys" ? chaveGuardada : (r.data?.[0] ?? null) };
              };
            }
            return (a: unknown, b: unknown) => {
              if (["insert", "update", "delete"].includes(metodo)) {
                consulta.operacao = metodo;
                consulta.linha = a as Record<string, unknown>;
              }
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

import { DELETE, GET as GET_UMA, PATCH } from "./[id]/route";
import { GET, POST } from "./route";

const req = (metodo: string, corpo?: unknown, url = "http://x/api/v1/companies") =>
  new NextRequest(url, {
    method: metodo,
    ...(corpo ? { body: JSON.stringify(corpo), headers: { "content-type": "application/json" } } : {}),
  });
const params = { params: Promise.resolve({ id: EMPRESA }) };
const escritas = () => consultas.filter((c) => c.operacao !== "select");

beforeEach(() => {
  consultas.length = 0;
  auditadas.length = 0;
  papel = "agent";
  suporteBloqueia = false;
  erroDoInsert = null;
  linhasVinculadas = 1;
  chaveGuardada = null;
  erroDaLista = null;
});

describe("papel e suporte", () => {
  it("viewer lê e não cria, não altera, não apaga", async () => {
    papel = "viewer";
    expect((await GET(req("GET"))).status).toBe(200);
    expect((await POST(req("POST", { name: "X" }))).status).toBe(403);
    expect((await PATCH(req("PATCH", { name: "X" }), params)).status).toBe(403);
    expect((await DELETE(req("DELETE"), params)).status).toBe(403);
    expect(escritas()).toEqual([]);
  });

  it("agent não apaga; manager apaga e o audit diz quantos contatos ficaram sem empresa", async () => {
    expect((await DELETE(req("DELETE"), params)).status).toBe(403);
    papel = "manager";
    expect((await DELETE(req("DELETE"), params)).status).toBe(204);
    expect(auditadas.at(-1)).toMatchObject({ action: "company.deleted", metadata: { contatos_desvinculados: 1 } });
  });

  it("sessão de suporte somente leitura não escreve", async () => {
    papel = "admin";
    suporteBloqueia = true;
    expect((await POST(req("POST", { name: "X" }))).status).toBe(403);
    expect((await PATCH(req("PATCH", { name: "X" }), params)).status).toBe(403);
    expect((await DELETE(req("DELETE"), params)).status).toBe(403);
    expect(consultas).toEqual([]);
  });
});

describe("CNPJ", () => {
  it("inválido: 422, sem escrever", async () => {
    expect((await POST(req("POST", { name: "X", cnpj: "12.345.678/0001-00" }))).status).toBe(422);
    expect(escritas()).toEqual([]);
  });

  it("ausente: 201, com a organização da sessão e nunca a do corpo", async () => {
    const res = await POST(req("POST", { name: "X", organization_id: "99999999-9999-4999-8999-999999999999" }));
    expect(res.status).toBe(201);
    expect(escritas()[0]!.linha).toMatchObject({ name: "X", organization_id: ORG });
    expect(auditadas[0]).toMatchObject({ action: "company.created" });
  });

  it("com máscara e minúsculas é gravado normalizado", async () => {
    await POST(req("POST", { name: "X", cnpj: "12.abc.345/01de-35" }));
    expect(escritas()[0]!.linha).toMatchObject({ cnpj: "12ABC34501DE35" });
  });

  it("repetido: 409 dizendo qual empresa o usa", async () => {
    erroDoInsert = { code: "23505", message: "duplicate" };
    const res = await POST(req("POST", { name: "X", cnpj: "12345678000195" }));
    expect(res.status).toBe(409);
    const corpo = await res.json();
    expect(corpo.error.code).toBe("company_cnpj_taken");
    expect(corpo.error.message).toContain("Padaria Sol");
  });
});

const LIMITES = {
  postal_code: 20,
  street: 200,
  street_number: 20,
  address_complement: 100,
  district: 100,
  city: 100,
  state: 100,
  state_registration: 40,
  municipal_registration: 40,
} as const;

describe("endereço e inscrições (CA-6, CA-8)", () => {
  it("grava o endereço e as inscrições como digitados, com pontuação", async () => {
    const corpo = {
      name: "X",
      postal_code: "30130-000",
      street: "Rua A",
      street_number: "S/N",
      address_complement: "Sala 3",
      district: "Centro",
      city: "Belo Horizonte",
      state: "MG",
      state_registration: "123.456.789-00",
      municipal_registration: "M-12/34",
    };
    expect((await POST(req("POST", corpo))).status).toBe(201);
    expect(escritas()[0]!.linha).toMatchObject(corpo);
  });

  it("sem endereço é aceito, e texto vazio vira nulo", async () => {
    expect((await POST(req("POST", { name: "X" }))).status).toBe(201);
    await POST(req("POST", { name: "Y", street: "   ", state_registration: "" }));
    expect(escritas()[1]!.linha).toMatchObject({ street: null, state_registration: null });
  });

  it("null no PATCH limpa a parte", async () => {
    expect((await PATCH(req("PATCH", { city: null, state_registration: null }), params)).status).toBe(200);
    expect(escritas()[0]!.linha).toEqual({ city: null, state_registration: null });
  });

  it.each(Object.entries(LIMITES))("%s: até %i passa, um a mais é 422 e nada é gravado", async (campo, limite) => {
    expect((await POST(req("POST", { name: "X", [campo]: "a".repeat(limite) }))).status).toBe(201);
    consultas.length = 0;
    expect((await POST(req("POST", { name: "X", [campo]: "a".repeat(limite + 1) }))).status).toBe(422);
    expect((await PATCH(req("PATCH", { [campo]: "a".repeat(limite + 1) }), params)).status).toBe(422);
    expect(escritas()).toEqual([]);
  });
});

describe("leitura", () => {
  const filtrosDe = (tabela: string) => consultas.filter((c) => c.tabela === tabela).map((c) => c.filtros);

  it("toda consulta filtra a organização, e os contatos mesclados ficam de fora", async () => {
    expect((await GET_UMA(req("GET"), params)).status).toBe(200);
    for (const c of consultas) expect(c.filtros).toContainEqual(["eq", "organization_id", ORG]);
    for (const filtros of filtrosDe("contacts")) {
      expect(filtros).toContainEqual(["is", "is_merged_into", null]);
    }
    expect(filtrosDe("crm_leads")[0]).toContainEqual(["in", "contact_id", [CONTATO]]);
  });

  it("avisa quando há mais contatos e negócios do que o teto", async () => {
    linhasVinculadas = 201;
    const corpo = (await (await GET_UMA(req("GET"), params)).json()).data;
    expect(corpo).toMatchObject({ has_more_contacts: true, has_more_leads: true });
    expect(corpo.contacts).toHaveLength(200);
    expect(corpo.leads).toHaveLength(200);
  });

  it("até o teto, não avisa", async () => {
    linhasVinculadas = 200;
    const corpo = (await (await GET_UMA(req("GET"), params)).json()).data;
    expect(corpo).toMatchObject({ has_more_contacts: false, has_more_leads: false });
  });

  it("a lista traz a contagem de contatos", async () => {
    const corpo = await (await GET(req("GET"))).json();
    expect(corpo.data[0]).toMatchObject({ id: EMPRESA, contacts_count: 1 });
    expect(corpo.meta).toMatchObject({ has_more: false });
  });

  it("cursor adulterado é recusado", async () => {
    expect((await GET(req("GET", undefined, "http://x/api/v1/companies?cursor=abc"))).status).toBe(400);
  });
});

describe("Idempotency-Key e erro 500 (#197)", () => {
  const comChave = (corpo: unknown) =>
    new NextRequest("http://x/api/v1/companies", {
      method: "POST",
      body: JSON.stringify(corpo),
      headers: { "content-type": "application/json", "Idempotency-Key": "k-1" },
    });

  it("mesma chave e mesmo corpo reproduz; outro corpo é 409, sem gravar", async () => {
    expect((await POST(comChave({ name: "X" }))).status).toBe(201);
    const gravada = consultas.find((c) => c.tabela === "idempotency_keys" && c.operacao === "insert")!.linha!;
    chaveGuardada = { request_hash: gravada.request_hash as string, response_body: gravada.response_body };

    consultas.length = 0;
    const repetida = await POST(comChave({ name: "X" }));
    expect(repetida.status).toBe(200);
    expect(repetida.headers.get("Idempotent-Replay")).toBe("true");
    expect(escritas()).toEqual([]);

    const outra = await POST(comChave({ name: "Y" }));
    expect(outra.status).toBe(409);
    expect((await outra.json()).error.code).toBe("idempotency_conflict");
    expect(escritas()).toEqual([]);
  });

  it("a leitura da chave só considera as que não venceram", async () => {
    await POST(comChave({ name: "X" }));
    const leitura = consultas.find((c) => c.tabela === "idempotency_keys" && c.operacao === "select")!;
    expect(leitura.filtros.some(([op, coluna]) => op === "gt" && coluna === "expires_at")).toBe(true);
  });

  it("o recibo é DE QUEM criou: a leitura filtra por `created_by` e a gravação o leva (P1d-3)", async () => {
    await POST(comChave({ name: "X" }));
    const leitura = consultas.find((c) => c.tabela === "idempotency_keys" && c.operacao === "select")!;
    expect(leitura.filtros).toContainEqual(["eq", "created_by", USER]);
    expect(leitura.filtros).toContainEqual(["eq", "organization_id", ORG]);
    const gravada = consultas.find((c) => c.tabela === "idempotency_keys" && c.operacao === "insert")!.linha!;
    expect(gravada).toMatchObject({ created_by: USER, organization_id: ORG });
  });

  it("erro do banco não leva o texto do Postgres ao cliente", async () => {
    erroDaLista = { code: "42501", message: 'new row violates row-level security policy for table "crm_companies"' };
    const res = await GET(req("GET"));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toMatch(/row-level|crm_companies/);
  });
});
