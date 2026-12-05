/**
 * As rotas que escrevem com o client admin só alcançam o que a pessoa vê (#67, T4b, CA-3 e CA-7).
 *
 * A regra é a da RLS (provada no banco, `tests/invariants/tabelas-seguem-a-conversa.test.ts`). Aqui se prova a LIGAÇÃO:
 * a sessão é consultada antes, o que ela não devolve não é escrito, e a lista não é lida pelo client admin.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "22222222-2222-4222-8222-222222222222";
const VISIVEL = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ALHEIO = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

let abertosVisiveis: string[] = [];
const escritasAdmin: Array<{ tabela: string; ids: unknown }> = [];
const leiturasAdmin: string[] = [];

function sessao() {
  return {
    from() {
      let alvo: string | null = null;
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit"]) q[m] = () => q;
      q.eq = (coluna: string, valor: string) => {
        if (coluna === "id") alvo = valor;
        return q;
      };
      q.maybeSingle = async () => ({ data: alvo === VISIVEL ? { id: VISIVEL } : null, error: null });
      q.then = (ok: (v: unknown) => unknown) => ok({ data: abertosVisiveis.map((id) => ({ id })), count: abertosVisiveis.length, error: null });
      return q;
    },
  };
}

function admin() {
  return {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      escritasAdmin.push({ tabela: fn, ids: args.p_demanda });
      return { data: {}, error: null };
    },
    from(tabela: string) {
      let escrevendo = false;
      let ids: unknown = null;
      const q: Record<string, unknown> = {};
      q.update = () => ((escrevendo = true), q);
      q.select = () => {
        if (!escrevendo) leiturasAdmin.push(tabela);
        return q;
      };
      q.eq = (coluna: string, valor: unknown) => ((coluna === "id" ? (ids = valor) : null), q);
      q.is = () => q;
      q.in = (_c: string, valores: string[]) => {
        ids = valores;
        abertosVisiveis = abertosVisiveis.filter((i) => !valores.includes(i));
        return q;
      };
      const fim = () => {
        escritasAdmin.push({ tabela, ids });
        return { data: Array.isArray(ids) ? ids.map((id) => ({ id })) : { id: ids }, error: null };
      };
      q.maybeSingle = async () => fim();
      q.then = (ok: (v: unknown) => unknown) => ok(fim());
      return q;
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => sessao() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => admin() }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: async () => null }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/ai/inbox-destino", () => ({ resolverDestinosDosAvisos: async (_c: unknown, _o: unknown, _r: unknown, itens: unknown) => itens }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () => ({ ok: true, user: { id: "u1", idioma: "pt-BR" }, org: { orgId: ORG, role: "agent" } }),
}));

const pedido = (corpo?: unknown) =>
  new Request("http://x/api", { method: corpo ? "PATCH" : "GET", ...(corpo ? { body: JSON.stringify(corpo) } : {}) }) as never;
const rota = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  abertosVisiveis = [VISIVEL];
  escritasAdmin.length = 0;
  leiturasAdmin.length = 0;
});

describe("avisos", () => {
  it("a lista e a contagem saem da sessão: o client admin não lê nada", async () => {
    const { GET } = await import("@/app/api/v1/ai/inbox/route");
    const r = await (await GET(pedido())).json();
    expect(r.data.open_count).toBe(1);
    expect(leiturasAdmin).toEqual([]);
  });

  it("aviso fora do alcance responde 404 e nada é escrito; o visível é atualizado", async () => {
    const { PATCH } = await import("@/app/api/v1/ai/inbox/[id]/route");
    expect((await PATCH(pedido({ status: "resolved" }), rota(ALHEIO))).status).toBe(404);
    expect(escritasAdmin).toEqual([]);
    expect((await PATCH(pedido({ status: "resolved" }), rota(VISIVEL))).status).toBe(200);
    expect(escritasAdmin).toHaveLength(1);
  });

  it("resolver todos escreve só os ids que a sessão devolveu", async () => {
    const { POST } = await import("@/app/api/v1/ai/inbox/resolve-all/route");
    const r = await (await POST(new Request("http://x/api", { method: "POST" }))).json();
    expect(r.data.resolved_count).toBe(1);
    expect(escritasAdmin).toEqual([{ tabela: "agent_inbox_items", ids: [VISIVEL] }]);
  });
});

describe("demandas", () => {
  it("demanda fora do alcance responde 404 nos dois verbos, sem escrever nem encerrar", async () => {
    const { PATCH } = await import("@/app/api/v1/demandas/[id]/route");
    expect((await PATCH(pedido({ proximo_passo: "ligar amanhã" }), rota(ALHEIO))).status).toBe(404);
    expect((await PATCH(pedido({ action: "encerrar", expected_revision: 1, desfecho: "resolvida" }), rota(ALHEIO))).status).toBe(404);
    expect(escritasAdmin).toEqual([]);
  });
});
