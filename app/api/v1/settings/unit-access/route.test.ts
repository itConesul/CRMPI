/**
 * `PATCH /api/v1/settings/unit-access` (spec 263, PR8): ligar exige o isolamento por departamento (Q-1) e nunca liga o outro em
 * silêncio; desligar é sempre permitido; mandar o valor que já vale não grava nem audita; o merge do jsonb é não destrutivo; só
 * `admin`. A prévia vem do servidor em modo leitura.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { createAdminClient } from "@/lib/supabase/admin";

import { GET, PATCH } from "./route";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));

const ORG = "22222222-2222-4222-8222-222222222222";
const USER = "11111111-1111-4111-8111-111111111111";

function banco(settings: Record<string, unknown> | null) {
  const updates: unknown[] = [];
  const rpcs: string[] = [];
  const client = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { settings }, error: null }) }) }),
      update: (v: unknown) => ({ eq: async () => (updates.push(v), { error: null }) }),
    }),
    rpc: async (fn: string) => (rpcs.push(fn), { data: { operadores: 3 }, error: null }),
  };
  vi.mocked(createAdminClient).mockReturnValue(client as never);
  return { updates, rpcs };
}
const req = (corpo: unknown) =>
  new NextRequest("http://localhost/api/v1/settings/unit-access", { method: "PATCH", body: JSON.stringify(corpo), headers: { "content-type": "application/json" } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireRole).mockResolvedValue({ ok: true, user: { id: USER, idioma: "pt-BR" }, org: { orgId: ORG, name: "O", role: "admin" } } as never);
});

describe("PATCH /settings/unit-access", () => {
  it("exige admin", async () => {
    vi.mocked(requireRole).mockResolvedValue({ ok: false, response: new Response("{}", { status: 403 }) } as never);
    const db = banco({});
    expect((await PATCH(req({ enabled: true }))).status).toBe(403);
    expect(db.updates).toHaveLength(0);
    expect(vi.mocked(requireRole).mock.calls[0]![0]).toBe("admin");
  });

  it("ligar SEM o isolamento por departamento → 409 department_isolation_required, nada gravado", async () => {
    const db = banco({ visibility_mode: "all" });
    const r = await PATCH(req({ enabled: true }));
    expect(r.status).toBe(409);
    expect((await r.json()).error.code).toBe("department_isolation_required");
    expect(db.updates).toHaveLength(0);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });

  it("ligar COM o isolamento liga, preserva as outras chaves e audita antes/depois", async () => {
    const db = banco({ visibility_mode: "all", department_isolation: { enabled: true }, routing: { x: 1 } });
    expect((await PATCH(req({ enabled: true }))).status).toBe(200);
    expect(db.updates).toEqual([{ settings: { visibility_mode: "all", department_isolation: { enabled: true }, routing: { x: 1 }, unit_access: { enabled: true } } }]);
    expect(vi.mocked(audit)).toHaveBeenCalledWith(expect.objectContaining({ action: "unit_access.changed", metadata: { previous: false, new: true } }));
  });

  it("desligar é sempre permitido (mesmo com o isolamento desligado) e preserva as outras chaves de unit_access", async () => {
    const db = banco({ unit_access: { enabled: true, nota: "x" } });
    expect((await PATCH(req({ enabled: false }))).status).toBe(200);
    expect(db.updates).toEqual([{ settings: { unit_access: { enabled: false, nota: "x" } } }]);
  });

  it("o valor que já vale não grava nem audita", async () => {
    const db = banco({ department_isolation: { enabled: true }, unit_access: { enabled: true } });
    expect((await PATCH(req({ enabled: true }))).status).toBe(200);
    expect(db.updates).toHaveLength(0);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });

  it("só o booleano true conta: 'true' e 1 são recusados (422/400) e nada é gravado", async () => {
    const db = banco({ department_isolation: { enabled: true } });
    for (const enabled of ["true", 1, null]) expect((await PATCH(req({ enabled }))).status).toBeGreaterThanOrEqual(400);
    expect(db.updates).toHaveLength(0);
  });
});

describe("GET /settings/unit-access", () => {
  it("devolve o estado, o do isolamento e a prévia (o servidor calcula em modo leitura)", async () => {
    const db = banco({ department_isolation: { enabled: true } });
    const r = await GET(new NextRequest("http://localhost/api/v1/settings/unit-access"));
    expect(r.status).toBe(200);
    expect((await r.json()).data).toEqual({ enabled: false, department_isolation_enabled: true, preview: { operadores: 3 } });
    expect(db.rpcs).toEqual(["fn_unit_access_preview"]);
  });
});
