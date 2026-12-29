import { beforeEach, describe, expect, it, vi } from "vitest";

/** O administrador da plataforma entra em qualquer unidade ativa; ninguém mais ganha vínculo por aqui (decisão de 2026-12-29). */
const h = vi.hoisted(() => ({ guard: vi.fn(), troca: vi.fn(), mfa: vi.fn(), audit: vi.fn(), org: vi.fn(), upsert: vi.fn() }));
vi.mock("@/lib/auth/requirePlatformAdmin", () => ({ requirePlatformAdmin: h.guard }));
vi.mock("@/app/actions/shell/setActiveOrg", () => ({ setActiveOrg: h.troca }));
vi.mock("@/lib/auth/server", () => ({ mfaEmDivida: h.mfa }));
vi.mock("@/lib/audit", () => ({ audit: h.audit }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      if (tabela === "organizations") {
        const q = { select: () => q, eq: () => q, maybeSingle: h.org };
        return q;
      }
      return { upsert: (...a: unknown[]) => ({ select: () => ({ single: () => h.upsert(...a) }) }) };
    },
  }),
}));
import { entrarNaUnidade } from "@/app/actions/admin/entrarNaUnidade";

const eu = "a2180000-0000-4000-8000-000000000001";
const org = "a2180000-0000-4000-8000-000000000002";

beforeEach(() => {
  vi.resetAllMocks();
  h.guard.mockResolvedValue({ user: { id: eu }, platformAdmin: { scope: "full" } });
  h.troca.mockResolvedValueOnce({ ok: false, error: "forbidden" }).mockResolvedValue({ ok: true });
  h.mfa.mockResolvedValue(false);
  h.org.mockResolvedValue({ data: { id: org }, error: null });
  h.upsert.mockResolvedValue({ data: { id: "v1" }, error: null });
});

describe("entrarNaUnidade", () => {
  it("sem participar: vira admin da unidade, registra e entra", async () => {
    expect(await entrarNaUnidade(org)).toEqual({ ok: true });
    expect(h.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ organization_id: org, user_id: eu, role: "admin", revoked_at: null }),
      { onConflict: "user_id,organization_id" },
    );
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "member.accepted", organizationId: org, actingAsPlatformAdmin: true }),
    );
  });

  it("quem já participa só troca: o papel que tem não é tocado", async () => {
    h.troca.mockReset().mockResolvedValue({ ok: true });
    expect(await entrarNaUnidade(org)).toEqual({ ok: true });
    expect(h.upsert).not.toHaveBeenCalled();
  });

  it("não cria vínculo para suporte somente leitura, dívida de MFA, outra recusa ou unidade inativa", async () => {
    h.guard.mockResolvedValueOnce({ user: { id: eu }, platformAdmin: { scope: "support_readonly" } });
    expect((await entrarNaUnidade(org)).ok).toBe(false);
    h.troca.mockReset().mockResolvedValue({ ok: false, error: "forbidden" });
    h.mfa.mockResolvedValueOnce(true);
    expect((await entrarNaUnidade(org)).ok).toBe(false);
    h.troca.mockResolvedValueOnce({ ok: false, error: "auth_required" });
    expect((await entrarNaUnidade(org)).ok).toBe(false);
    h.org.mockResolvedValueOnce({ data: null, error: null });
    expect(await entrarNaUnidade(org)).toEqual({ ok: false, error: "inactive_organization" });
    expect(h.upsert).not.toHaveBeenCalled();
  });

  it("quem não administra a plataforma nem chega à consulta", async () => {
    h.guard.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(entrarNaUnidade(org)).rejects.toThrow();
    expect(h.troca).not.toHaveBeenCalled();
    expect(h.upsert).not.toHaveBeenCalled();
  });
});
