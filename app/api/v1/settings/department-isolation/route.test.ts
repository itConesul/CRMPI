/**
 * `/api/v1/settings/department-isolation` (PRD-01 / #67, T5d): o ESCRITOR do interruptor do isolamento por setor
 * (`organizations.settings.department_isolation.enabled`, desligado por padrão). Sem ele a chave só era lida, por
 * `lib/visibilidade/carregar.ts`, e o isolamento nunca entraria em vigor. Quem lê, quem grava, a validação, o merge não
 * destrutivo do `settings` e o audit com antes e depois.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "22222222-2222-4222-8222-222222222222";
const OUTRA_ORG = "99999999-9999-4999-8999-999999999999";
const USER = "11111111-1111-4111-8111-111111111111";

interface Gravacao {
  settings: Record<string, unknown>;
  filtros: Array<[string, unknown]>;
}

const gravacoes: Gravacao[] = [];
const leituras: Array<{ cliente: "sessao" | "admin"; filtros: Array<[string, unknown]> }> = [];
const auditadas: Array<Record<string, unknown>> = [];
let papel = "admin";
let suporteBloqueia = false;
let settingsAtuais: unknown = {};
let organizacaoExiste = true;
let erroDeLeitura = false;
let erroDeGravacao = false;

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
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => clienteFalso("sessao") }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => clienteFalso("admin") }));

function clienteFalso(cliente: "sessao" | "admin") {
  return {
    from(tabela: string) {
      expect(tabela).toBe("organizations");
      return {
        select: () => {
          const filtros: Array<[string, unknown]> = [];
          leituras.push({ cliente, filtros });
          return {
            eq(coluna: string, valor: unknown) {
              filtros.push([coluna, valor]);
              return {
                maybeSingle: async () => {
                  if (erroDeLeitura) return { data: null, error: { message: "detalhe interno do banco" } };
                  return { data: organizacaoExiste ? { settings: settingsAtuais } : null, error: null };
                },
              };
            },
          };
        },
        update: (valores: { settings: Record<string, unknown> }) => {
          const g: Gravacao = { settings: valores.settings, filtros: [] };
          gravacoes.push(g);
          return {
            eq: async (coluna: string, valor: unknown) => {
              g.filtros.push([coluna, valor]);
              return { error: erroDeGravacao ? { message: "detalhe interno do banco" } : null };
            },
          };
        },
      };
    },
  };
}

const URL_ = "http://localhost/api/v1/settings/department-isolation";
const get = () => new NextRequest(URL_);
const patch = (corpo: unknown) =>
  new NextRequest(URL_, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
const corpoDe = async (r: Response) => (await r.json()) as { data?: { enabled: boolean }; error?: { code: string } };

beforeEach(() => {
  gravacoes.length = 0;
  leituras.length = 0;
  auditadas.length = 0;
  papel = "admin";
  suporteBloqueia = false;
  settingsAtuais = {};
  organizacaoExiste = true;
  erroDeLeitura = false;
  erroDeGravacao = false;
});

describe("GET", () => {
  it("devolve o estado, DESLIGADO quando a chave não existe (o padrão de fábrica)", async () => {
    const { GET } = await import("./route");
    const r = await GET(get());
    expect(r.status).toBe(200);
    expect((await corpoDe(r)).data).toEqual({ enabled: false });
  });

  it("devolve LIGADO só com o booleano `true`; 'true', 1 e objeto vazio não ligam (a mesma leitura do servidor)", async () => {
    const { GET } = await import("./route");
    settingsAtuais = { department_isolation: { enabled: true } };
    expect((await corpoDe(await GET(get()))).data).toEqual({ enabled: true });
    for (const enabled of ["true", 1, null, undefined]) {
      settingsAtuais = { department_isolation: { enabled } };
      expect((await corpoDe(await GET(get()))).data, String(enabled)).toEqual({ enabled: false });
    }
    settingsAtuais = { department_isolation: "ligado" };
    expect((await corpoDe(await GET(get()))).data).toEqual({ enabled: false });
  });

  it("lê a organização da SESSÃO (nunca de parâmetro), com o client de sessão", async () => {
    const { GET } = await import("./route");
    await GET(get());
    expect(leituras[0]).toEqual({ cliente: "sessao", filtros: [["id", ORG]] });
  });

  it("só o admin lê: manager, agent e viewer recebem 403", async () => {
    const { GET } = await import("./route");
    for (const p of ["manager", "agent", "viewer"]) {
      papel = p;
      expect((await GET(get())).status, p).toBe(403);
    }
    expect(leituras).toHaveLength(0);
  });

  it("organização que a leitura não devolve: 404; erro do banco: 500", async () => {
    const { GET } = await import("./route");
    organizacaoExiste = false;
    expect((await GET(get())).status).toBe(404);
    organizacaoExiste = true;
    erroDeLeitura = true;
    const falhou = await GET(get());
    expect(falhou.status).toBe(500);
    expect(await falhou.text()).not.toContain("detalhe interno");
  });
});

describe("PATCH", () => {
  it("o admin LIGA: grava `enabled: true`, com o client ADMIN e filtrando a organização da sessão", async () => {
    const { PATCH } = await import("./route");
    const r = await PATCH(patch({ enabled: true }));
    expect(r.status).toBe(200);
    expect((await corpoDe(r)).data).toEqual({ enabled: true });
    expect(gravacoes).toHaveLength(1);
    expect(gravacoes[0]!.settings).toMatchObject({ department_isolation: { enabled: true } });
    expect(gravacoes[0]!.filtros).toEqual([["id", ORG]]);
    expect(leituras[0]?.cliente).toBe("admin");
  });

  it("DESLIGAR com o acesso por unidade LIGADO → 409 e nada gravado (a unidade vem um degrau acima do setor)", async () => {
    settingsAtuais = { department_isolation: { enabled: true }, unit_access: { enabled: true } };
    const { PATCH } = await import("./route");
    const r = await PATCH(patch({ enabled: false }));
    expect(r.status).toBe(409);
    expect((await corpoDe(r)).error?.code).toBe("unit_access_requires_department_isolation");
    expect(gravacoes).toHaveLength(0);
    expect(auditadas).toHaveLength(0);
  });

  it("com o acesso por unidade LIGADO, LIGAR o isolamento (já ligado) segue sem erro e sem gravar", async () => {
    settingsAtuais = { department_isolation: { enabled: true }, unit_access: { enabled: true } };
    const { PATCH } = await import("./route");
    expect((await PATCH(patch({ enabled: true }))).status).toBe(200);
    expect(gravacoes).toHaveLength(0);
  });

  it("DESLIGA: grava `enabled: false`", async () => {
    settingsAtuais = { department_isolation: { enabled: true } };
    const { PATCH } = await import("./route");
    expect((await PATCH(patch({ enabled: false }))).status).toBe(200);
    expect(gravacoes[0]!.settings).toMatchObject({ department_isolation: { enabled: false } });
  });

  it("MERGE não destrutivo: preserva as outras chaves do settings e as outras chaves do próprio `department_isolation`", async () => {
    settingsAtuais = {
      visibility_mode: "own",
      routing: { x: 1 },
      business_hours: { timezone: "UTC", windows: [] },
      department_isolation: { enabled: false, nota: "preservar" },
    };
    const { PATCH } = await import("./route");
    await PATCH(patch({ enabled: true }));
    expect(gravacoes[0]!.settings).toEqual({
      visibility_mode: "own",
      routing: { x: 1 },
      business_hours: { timezone: "UTC", windows: [] },
      department_isolation: { enabled: true, nota: "preservar" },
    });
  });

  it("`department_isolation` malformado (string) é substituído por um objeto válido, sem lançar", async () => {
    settingsAtuais = { department_isolation: "ligado", routing: { x: 1 } };
    const { PATCH } = await import("./route");
    expect((await PATCH(patch({ enabled: true }))).status).toBe(200);
    expect(gravacoes[0]!.settings).toEqual({ department_isolation: { enabled: true }, routing: { x: 1 } });
  });

  it("audita com o ANTES e o DEPOIS: é uma regra que muda o que as pessoas veem", async () => {
    const { PATCH } = await import("./route");
    await PATCH(patch({ enabled: true }));
    expect(auditadas.at(-1)).toMatchObject({
      action: "department_isolation.changed",
      actorUserId: USER,
      organizationId: ORG,
      resourceType: "organization",
      resourceId: ORG,
      metadata: { previous: false, new: true },
    });
  });

  it("mandar o valor que JÁ está em vigor: 200, e nada é gravado nem auditado (não houve efeito)", async () => {
    settingsAtuais = { department_isolation: { enabled: true } };
    const { PATCH } = await import("./route");
    const r = await PATCH(patch({ enabled: true }));
    expect(r.status).toBe(200);
    expect((await corpoDe(r)).data).toEqual({ enabled: true });
    expect(gravacoes).toHaveLength(0);
    expect(auditadas).toHaveLength(0);
  });

  it("a organização vem da sessão, nunca do corpo", async () => {
    const { PATCH } = await import("./route");
    await PATCH(patch({ enabled: true, organization_id: OUTRA_ORG }));
    expect(gravacoes[0]!.filtros).toEqual([["id", ORG]]);
    expect(auditadas.at(-1)).toMatchObject({ organizationId: ORG });
  });

  it("corpo inválido: 422, e nada é gravado (`enabled` é booleano de verdade)", async () => {
    const { PATCH } = await import("./route");
    for (const corpo of [{}, { enabled: "true" }, { enabled: 1 }, { enabled: null }, []]) {
      expect((await PATCH(patch(corpo))).status, JSON.stringify(corpo)).toBe(422);
    }
    expect(gravacoes).toHaveLength(0);
  });

  it("manager, agent e viewer recebem 403, e a sessão de suporte somente leitura também: nada é gravado", async () => {
    const { PATCH } = await import("./route");
    for (const p of ["manager", "agent", "viewer"]) {
      papel = p;
      expect((await PATCH(patch({ enabled: true }))).status, p).toBe(403);
    }
    papel = "admin";
    suporteBloqueia = true;
    expect((await PATCH(patch({ enabled: true }))).status).toBe(403);
    expect(gravacoes).toHaveLength(0);
    expect(auditadas).toHaveLength(0);
  });

  it("erro ao ler: 500 sem gravar; erro ao gravar: 500 SEM auditar (não se registra o que não aconteceu)", async () => {
    const { PATCH } = await import("./route");
    erroDeLeitura = true;
    const leitura = await PATCH(patch({ enabled: true }));
    expect(leitura.status).toBe(500);
    expect(await leitura.text()).not.toContain("detalhe interno");
    expect(gravacoes).toHaveLength(0);
    erroDeLeitura = false;
    erroDeGravacao = true;
    const gravacao = await PATCH(patch({ enabled: true }));
    expect(gravacao.status).toBe(500);
    expect(await gravacao.text()).not.toContain("detalhe interno");
    expect(auditadas).toHaveLength(0);
  });
});
