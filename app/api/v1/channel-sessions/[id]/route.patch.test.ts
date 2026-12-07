/**
 * PATCH /api/v1/channel-sessions/[id] — departamento do número (spec 263, PR2 / #135).
 *
 * O dublê grava o `update` e aplica os filtros, para provar que a rota filtra por organização (um canal de outra
 * organização é 404 e não escreve) e que a FK composta recusada vira 422, não 500.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { createAdminClient } from "@/lib/supabase/admin";

import { PATCH } from "./route";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ loadAuthUser: vi.fn(), resolveActiveOrg: vi.fn(), mfaEmDivida: vi.fn(async () => false) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));

const ORG = "22222222-2222-4222-8222-222222222222";
const OUTRA = "33333333-3333-4333-8333-333333333333";
const USER = "11111111-1111-4111-8111-111111111111";
const CANAL = "44444444-4444-4444-8444-444444444444";
const SETOR = "55555555-5555-4555-8555-555555555555";

type Linha = Record<string, unknown>;

function banco(opts: { linhas?: Linha[]; erroNoUpdate?: { code: string; message: string }; erroNoSelect?: boolean } = {}) {
  const linhas = opts.linhas ?? [{ id: CANAL, organization_id: ORG, department_id: null, archived_at: null }];
  const escritas: Array<{ patch: Linha; filtros: Array<[string, unknown]> }> = [];
  const q = (patch: Linha | null) => {
    const filtros: Array<[string, unknown]> = [];
    const api = {
      select: () => api,
      eq: (c: string, v: unknown) => (filtros.push([c, v]), api),
      is: (c: string, v: unknown) => (filtros.push([c, v]), api),
      maybeSingle: async () => {
        if (patch) {
          escritas.push({ patch, filtros: [...filtros] });
          if (opts.erroNoUpdate) return { data: null, error: opts.erroNoUpdate };
        }
        if (!patch && opts.erroNoSelect) return { data: null, error: { code: "XX000", message: "banco fora" } };
        const achada = linhas.find((l) => filtros.every(([c, v]) => (l[c] ?? null) === v));
        if (achada && patch) Object.assign(achada, patch);
        return { data: achada ? { ...achada } : null, error: null };
      },
    };
    return api;
  };
  vi.mocked(createAdminClient).mockReturnValue({ from: () => ({ select: () => q(null), update: (p: Linha) => q(p) }) } as never);
  return { escritas, linhas };
}

const req = (corpo: unknown, id = CANAL) =>
  new NextRequest(`http://localhost/api/v1/channel-sessions/${id}`, {
    method: "PATCH",
    body: JSON.stringify(corpo),
    headers: { "content-type": "application/json" },
  });
const ctx = (id = CANAL) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: USER },
    org: { orgId: ORG, name: "Org", role: "admin" },
  } as never);
});

describe("PATCH /api/v1/channel-sessions/[id]", () => {
  it("exige admin", async () => {
    const negado = new Response("{}", { status: 403 });
    vi.mocked(requireRole).mockResolvedValue({ ok: false, response: negado } as never);
    const db = banco();
    const r = await PATCH(req({ department_id: SETOR }), ctx());
    expect(r.status).toBe(403);
    expect(db.escritas).toHaveLength(0);
    expect(vi.mocked(requireRole).mock.calls[0]![0]).toBe("admin");
  });

  it("liga o número ao setor, filtra por organização e audita antes/depois", async () => {
    const db = banco();
    const r = await PATCH(req({ department_id: SETOR }), ctx());
    expect(r.status).toBe(200);
    expect(db.escritas).toHaveLength(1);
    expect(db.escritas[0]!.patch).toEqual({ department_id: SETOR });
    expect(db.escritas[0]!.filtros).toContainEqual(["organization_id", ORG]);
    expect(vi.mocked(audit)).toHaveBeenCalledWith(
      expect.objectContaining({ action: "channel.department_updated", resourceId: CANAL, metadata: { before: null, after: SETOR } }),
    );
  });

  it("null desliga o número do setor", async () => {
    const db = banco({ linhas: [{ id: CANAL, organization_id: ORG, department_id: SETOR, archived_at: null }] });
    const r = await PATCH(req({ department_id: null }), ctx());
    expect(r.status).toBe(200);
    expect(db.escritas[0]!.patch).toEqual({ department_id: null });
    expect(vi.mocked(audit)).toHaveBeenCalledWith(expect.objectContaining({ metadata: { before: SETOR, after: null } }));
  });

  it("falha de banco ao ler o canal → 500, não 404 'não encontrado'", async () => {
    const db = banco({ erroNoSelect: true });
    const r = await PATCH(req({ department_id: SETOR }), ctx());
    expect(r.status).toBe(500);
    expect(db.escritas).toHaveLength(0);
  });

  it("canal de OUTRA organização → 404 e nenhuma escrita", async () => {
    const db = banco({ linhas: [{ id: CANAL, organization_id: OUTRA, department_id: null, archived_at: null }] });
    const r = await PATCH(req({ department_id: SETOR }), ctx());
    expect(r.status).toBe(404);
    expect(db.escritas).toHaveLength(0);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });

  it("corpo inválido, campo extra ou id que não é uuid → 422 sem escrever", async () => {
    const db = banco();
    expect((await PATCH(req({ department_id: "não-é-uuid" }), ctx())).status).toBe(422);
    expect((await PATCH(req({}), ctx())).status).toBe(422);
    expect((await PATCH(req({ department_id: SETOR, status: "WORKING" }), ctx())).status).toBe(422);
    expect((await PATCH(req({ department_id: SETOR }), ctx("x"))).status).toBe(422);
    expect(db.escritas).toHaveLength(0);
  });

  it("a FK composta recusou (setor de outra organização ou inexistente) → 422, não 500", async () => {
    banco({ erroNoUpdate: { code: "23503", message: "channel_sessions_department_fk" } });
    const r = await PATCH(req({ department_id: SETOR }), ctx());
    expect(r.status).toBe(422);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });
});
