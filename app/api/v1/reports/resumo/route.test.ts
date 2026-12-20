import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { lerResumo } from "@/lib/gestao/resumo";

/**
 * GET /api/v1/reports/resumo — Central de Gestão. Piso `manager`; filtros validados; a leitura usa o client da SESSÃO
 * (o recorte é da RLS) e a organização vem do `requireRole`, nunca da query.
 */
vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/gestao/resumo", () => ({ lerResumo: vi.fn() }));

const ORG = "22222222-2222-4222-8222-222222222222";
const req = (qs = "") => new NextRequest(`http://localhost/api/v1/reports/resumo${qs}`);

function autorizado() {
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: "u", email: null, full_name: null, avatar_url: null, is_platform_admin: false, idioma: "pt-BR", organizations: [] },
    org: { orgId: ORG, name: "Org", role: "manager" },
  } as never);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(lerResumo).mockResolvedValue({ atual: {}, anterior: {}, por_funil: [], cortado: false } as never);
});

describe("GET /api/v1/reports/resumo", () => {
  it("piso manager: o 403 do requireRole volta como veio, sem ler nada", async () => {
    vi.mocked(requireRole).mockResolvedValue({ ok: false, response: fail("forbidden", "x", 403) } as never);
    const { GET } = await import("./route");
    const r = await GET(req());
    expect(r.status).toBe(403);
    expect(vi.mocked(requireRole).mock.calls[0]?.[0]).toBe("manager");
    expect(lerResumo).not.toHaveBeenCalled();
  });

  it("período fora de 7/30/90 e id inválido dão 422", async () => {
    autorizado();
    const { GET } = await import("./route");
    expect((await GET(req("?days=365"))).status).toBe(422);
    expect((await GET(req("?unit_id=nao-e-uuid"))).status).toBe(422);
  });

  it("lê com a organização do requireRole (nunca da query), repassando os filtros", async () => {
    autorizado();
    const { GET } = await import("./route");
    const U = "33333333-3333-4333-8333-333333333333";
    const r = await GET(req(`?days=7&unit_id=${U}&organization_id=44444444-4444-4444-8444-444444444444`));
    expect(r.status).toBe(200);
    const [filtro] = vi.mocked(lerResumo).mock.calls[0]!;
    expect(filtro).toMatchObject({ organizationId: ORG, unitId: U, departmentId: null, userId: null });
    expect(filtro.ate.getTime() - filtro.de.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
  });
});
