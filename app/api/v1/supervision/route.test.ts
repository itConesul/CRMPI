import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { fail } from "@/lib/api/wrappers";
import { orgTemAutomatico } from "@/lib/ai/agents/org-tem-automatico";
import { requireRole } from "@/lib/auth/require-role";
import type { AuthUser } from "@/lib/auth/types";
import { createClient } from "@/lib/supabase/server";
import { nomesDosAtendentes } from "@/lib/users/nome-do-atendente";

/**
 * GET /api/v1/supervision — spec 72b, T1.
 *
 * - CA-01: piso `manager`; papel menor recebe o 403 do `requireRole`.
 * - CA-02 (lado da rota): o parâmetro da Fila sai de `comandosDaFila(automaticoDaOrg)`,
 *   a mesma regra da rota de contadores. O par é INVERSO e é aqui que ele erraria:
 *   organização SEM automático no ar => a Fila INCLUI as conversas do comando automático.
 * - Risco 4 do `05-revisao.md`: acima do limite provisório a leitura estoura o
 *   `statement_timeout` (57014) e a rota devolve erro explicado, nunca número parcial.
 */

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/ai/agents/org-tem-automatico", () => ({ orgTemAutomatico: vi.fn() }));
vi.mock("@/lib/users/nome-do-atendente", () => ({ nomesDosAtendentes: vi.fn() }));

const ORG_ID = "22222222-2222-4222-8222-222222222222";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const OP_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OP_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function mockAuthzOk(role: "manager" | "admin" = "manager") {
  const user: AuthUser = {
    id: USER_ID,
    email: "g@example.com",
    full_name: null,
    avatar_url: null,
    is_platform_admin: false,
    idioma: "pt-BR" as const,
    organizations: [{ organization_id: ORG_ID, organization_name: "Org", role }],
  };
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user,
    org: { orgId: ORG_ID, name: "Org", role },
  });
}

const PAINEL = {
  na_fila: 3,
  em_atendimento: 2,
  finalizados_hoje: 5,
  tme_medio_segundos: 360,
  sessoes_com_resposta: 4,
  operadores: [
    { user_id: OP_A, online: true, chats_abertos: 2, tme_medio_segundos: 300, sessoes_com_resposta: 3 },
    { user_id: OP_B, online: false, chats_abertos: 0, tme_medio_segundos: null, sessoes_com_resposta: 0 },
  ],
};

interface StubCfg {
  rpc?: { data?: unknown; error?: { code?: string; message: string } | null };
  presenca?: { data?: unknown[] | null; error?: { message: string } | null };
}

function stubSupabase(cfg: StubCfg = {}) {
  const rpc = vi.fn(async () => cfg.rpc ?? { data: PAINEL, error: null });
  const eq = vi.fn(async () =>
    cfg.presenca ?? {
      data: [{ user_id: OP_A, last_heartbeat_at: "2026-12-17T12:00:00.000Z" }],
      error: null,
    },
  );
  const from = vi.fn(() => ({ select: () => ({ eq }) }));
  vi.mocked(createClient).mockResolvedValue({ rpc, from } as never);
  return { rpc, from, eq };
}

const req = () => new NextRequest("http://localhost/api/v1/supervision");

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(orgTemAutomatico).mockResolvedValue(true);
  vi.mocked(nomesDosAtendentes).mockResolvedValue(new Map([[OP_A, "Ana"]]));
});

describe("GET /api/v1/supervision", () => {
  it("manager lê os quatro números e a tabela, com nome e última atividade (CA-01)", async () => {
    mockAuthzOk("manager");
    const { rpc } = stubSupabase();

    const { GET } = await import("./route");
    const res = await GET(req());

    expect(res.status).toBe(200);
    expect(vi.mocked(requireRole).mock.calls[0]?.[0]).toBe("manager");
    expect(rpc).toHaveBeenCalledWith("fn_painel_supervisao", {
      p_org: ORG_ID,
      p_fila_inclui_automatico: false,
    });

    const body = (await res.json()) as { data: typeof PAINEL & { operadores: Record<string, unknown>[] } };
    expect(body.data.na_fila).toBe(3);
    expect(body.data.em_atendimento).toBe(2);
    expect(body.data.finalizados_hoje).toBe(5);
    expect(body.data.tme_medio_segundos).toBe(360);
    expect(body.data.operadores).toEqual([
      { ...PAINEL.operadores[0], name: "Ana", last_heartbeat_at: "2026-12-17T12:00:00.000Z" },
      // Sem nome resolvido e sem linha de presença: null declarado, a linha continua.
      { ...PAINEL.operadores[1], name: null, last_heartbeat_at: null },
    ]);
  });

  it("agent leva o 403 do requireRole e o banco não é lido (CA-01)", async () => {
    vi.mocked(requireRole).mockResolvedValue({
      ok: false,
      response: fail("forbidden_role", "Sem permissão.", 403),
    });
    const { rpc } = stubSupabase();

    const { GET } = await import("./route");
    const res = await GET(req());

    expect(res.status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    // automaticoDaOrg  ->  a Fila inclui o comando automático?
    [true, false],
    [false, true],
    // Não deu para saber: a convenção da regra é assumir que há automático.
    [undefined, false],
  ])(
    "automaticoDaOrg=%s => p_fila_inclui_automatico=%s, o mesmo conjunto de comandosDaFila (CA-02)",
    async (automatico, incluiAuto) => {
      mockAuthzOk();
      vi.mocked(orgTemAutomatico).mockResolvedValue(automatico);
      const { rpc } = stubSupabase();

      const { GET } = await import("./route");
      await GET(req());

      expect(rpc).toHaveBeenCalledWith("fn_painel_supervisao", {
        p_org: ORG_ID,
        p_fila_inclui_automatico: incluiAuto,
      });
    },
  );

  it("organização vazia: zeros, TME nulo e tabela vazia, sem erro (CA-14)", async () => {
    mockAuthzOk();
    stubSupabase({
      rpc: {
        data: {
          na_fila: 0,
          em_atendimento: 0,
          finalizados_hoje: 0,
          tme_medio_segundos: null,
          sessoes_com_resposta: 0,
          operadores: [],
        },
        error: null,
      },
      presenca: { data: [], error: null },
    });

    const { GET } = await import("./route");
    const res = await GET(req());

    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { tme_medio_segundos: unknown; operadores: unknown[] } };
    expect(body.data.tme_medio_segundos).toBeNull();
    expect(body.data.operadores).toEqual([]);
  });

  it("statement_timeout (57014) vira erro explicado, sem número nenhum (risco 4)", async () => {
    mockAuthzOk();
    stubSupabase({
      rpc: { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } },
    });

    const { GET } = await import("./route");
    const res = await GET(req());

    // 422, não 503: o 503 é repetido sozinho pelo apiClient e pelo TanStack, e
    // cada repetição é outra leitura de ~8 s que estoura de novo.
    expect(res.status).toBe(422);
    const body = (await res.json()) as { data?: unknown; error: { code: string; message: string } };
    expect(body.error.code).toBe("painel_acima_do_limite");
    expect(body.error.message).toMatch(/conversas/);
    expect(body.data).toBeUndefined();
  });

  it("outro erro do banco é 500 internal_error, não o erro de volume", async () => {
    mockAuthzOk();
    stubSupabase({ rpc: { data: null, error: { code: "42501", message: "permission denied" } } });

    const { GET } = await import("./route");
    const res = await GET(req());

    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("internal_error");
  });

  it("falha ao ler a presença não derruba o painel: last_heartbeat_at fica null", async () => {
    mockAuthzOk();
    stubSupabase({ presenca: { data: null, error: { message: "boom" } } });

    const { GET } = await import("./route");
    const res = await GET(req());

    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { operadores: { last_heartbeat_at: unknown }[] } };
    expect(body.data.operadores.map((o) => o.last_heartbeat_at)).toEqual([null, null]);
  });
});
