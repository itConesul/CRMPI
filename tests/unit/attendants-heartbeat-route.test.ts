/**
 * POST /api/v1/attendants/heartbeat — renova o sinal de vida do PRÓPRIO atendente.
 *
 * O que se prende aqui é o que tornaria a rota perigosa se mudasse:
 *  - user_id e organization_id vêm da sessão, nunca do body (doutrina multi-tenant);
 *  - só renova quem JÁ está online (`is_available = true` no filtro): a rota nunca liga
 *    ninguém, senão um ping jogaria conversa em quem não entrou na roleta;
 *  - não audita (1 batida/min/pessoa);
 *  - viewer é barrado, e acompanhamento de suporte também.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

import { fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createClient } from "@/lib/supabase/server";
import { POST } from "@/app/api/v1/attendants/heartbeat/route";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));

const ORG = "22222222-2222-4222-8222-222222222222";
const ANA = "11111111-1111-4111-8111-111111111111";
const BRUNO = "99999999-9999-4999-8999-999999999999";

function sessao() {
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: ANA },
    org: { orgId: ORG, name: "Org", role: "agent" },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
}

/** Dublê que registra os filtros e devolve `linhas` como as linhas tocadas. */
function fazerBanco(linhas: unknown[], erro: { message: string } | null = null) {
  const chamadas: { patch?: Record<string, unknown>; eq: [string, unknown][] } = { eq: [] };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const chain: any = {
    update: (patch: Record<string, unknown>) => {
      chamadas.patch = patch;
      return chain;
    },
    eq: (col: string, val: unknown) => {
      chamadas.eq.push([col, val]);
      return chain;
    },
    select: () => Promise.resolve({ data: erro ? null : linhas, error: erro }),
  };
  const from = vi.fn(() => chain);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  vi.mocked(createClient).mockResolvedValue({ from } as any);
  return { chamadas, from };
}

const req = (body?: unknown) =>
  new NextRequest("http://localhost/api/v1/attendants/heartbeat", {
    method: "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe("POST /api/v1/attendants/heartbeat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireSupportWrite).mockResolvedValue(null);
    sessao();
  });

  it("atendente online: renova só last_heartbeat_at, filtrando por org, usuário e is_available", async () => {
    const { chamadas, from } = fazerBanco([{ user_id: ANA }]);

    const res = await POST(req());
    const corpo = await res.json();

    expect(res.status).toBe(200);
    expect(corpo.data).toEqual({ renewed: true });
    expect(from).toHaveBeenCalledWith("attendant_availability");
    expect(Object.keys(chamadas.patch!)).toEqual(["last_heartbeat_at"]);
    expect(chamadas.eq).toEqual(
      expect.arrayContaining([
        ["organization_id", ORG],
        ["user_id", ANA],
        ["is_available", true],
      ]),
    );
  });

  it("o user_id do body é ignorado: o alvo é sempre quem está logado", async () => {
    const { chamadas } = fazerBanco([{ user_id: ANA }]);

    await POST(req({ user_id: BRUNO, organization_id: "x", is_available: true }));

    const alvo = chamadas.eq.find(([c]) => c === "user_id");
    expect(alvo).toEqual(["user_id", ANA]);
    expect(chamadas.eq.some(([, v]) => v === BRUNO)).toBe(false);
    expect(Object.keys(chamadas.patch!)).toEqual(["last_heartbeat_at"]);
  });

  it("atendente Offline: nenhuma linha tocada, renewed=false, e nada é ligado", async () => {
    const { chamadas } = fazerBanco([]);

    const res = await POST(req());

    expect((await res.json()).data).toEqual({ renewed: false });
    expect(chamadas.patch).not.toHaveProperty("is_available");
  });

  it("não escreve no audit log", async () => {
    fazerBanco([{ user_id: ANA }]);
    await POST(req());
    expect(audit).not.toHaveBeenCalled();
  });

  it("viewer é barrado antes de tocar o banco", async () => {
    vi.mocked(requireRole).mockResolvedValue({
      ok: false,
      response: fail("forbidden_role", "Requer role >= agent.", 403, {}),
    });
    const { from } = fazerBanco([]);

    const res = await POST(req());

    expect(res.status).toBe(403);
    expect(from).not.toHaveBeenCalled();
  });

  it("acompanhamento de suporte não mantém o atendente vivo", async () => {
    vi.mocked(requireSupportWrite).mockResolvedValue(fail("forbidden", "somente leitura", 403));
    const { from } = fazerBanco([]);

    const res = await POST(req());

    expect(res.status).toBe(403);
    expect(from).not.toHaveBeenCalled();
  });

  it("erro do banco vira 500", async () => {
    fazerBanco([], { message: "boom" });
    const res = await POST(req());
    expect(res.status).toBe(500);
  });
});
