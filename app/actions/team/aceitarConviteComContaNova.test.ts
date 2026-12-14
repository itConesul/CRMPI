/**
 * Aceite de convite por quem NÃO tem conta, sem `signUp()`: o cadastro público não existe, então é o SERVIDOR que cria o
 * usuário, com o e-mail do token assinado. Nada do que decide quem entra e com que papel vem do navegador.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { signInviteToken } from "@/lib/auth/invite-token";

const m = vi.hoisted(() => ({
  sessao: null as { id: string } | null,
  limitado: false,
  createUser: vi.fn(),
  deleteUser: vi.fn(),
  updateUserById: vi.fn(),
  rpc: vi.fn(),
  signIn: vi.fn(),
  audit: vi.fn(),
  cookie: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ set: m.cookie }), headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
}));
vi.mock("@/lib/audit", () => ({ audit: m.audit }));
vi.mock("@/lib/auth/rate-limit", () => ({
  authRateLimited: async () => m.limitado,
  AUTH_LIMITS: { invite_accept: {} },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: m.sessao } }), signInWithPassword: m.signIn },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: m.rpc,
    auth: { admin: { createUser: m.createUser, deleteUser: m.deleteUser, updateUserById: m.updateUserById } },
  }),
}));

import { aceitarConviteComContaNova } from "./aceitarConviteComContaNova";

const ORG = "11111111-1111-4111-8111-111111111111";
const token = (extra: Record<string, unknown> = {}) =>
  signInviteToken({
    invite_id: "22222222-2222-4222-8222-222222222222",
    email: "Convidada@Empresa.test",
    organization_id: ORG,
    role: "agent",
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...extra,
  });
const senha = { password: "senha-bem-grande", password_confirm: "senha-bem-grande" };

beforeEach(() => {
  m.sessao = null;
  m.limitado = false;
  for (const f of [m.createUser, m.deleteUser, m.updateUserById, m.rpc, m.signIn, m.audit, m.cookie]) f.mockReset();
  m.createUser.mockResolvedValue({ data: { user: { id: "novo" } }, error: null });
  m.rpc.mockResolvedValue({ data: { id: "vinculo", changed: true }, error: null });
  m.signIn.mockResolvedValue({ error: null });
});

describe("aceitarConviteComContaNova", () => {
  it("cria o usuário confirmado com o e-mail do TOKEN, vincula na organização e papel do token, e entra", async () => {
    await expect(aceitarConviteComContaNova(token(), senha)).rejects.toThrow("REDIRECT:/app");
    expect(m.createUser).toHaveBeenCalledWith({
      email: "convidada@empresa.test",
      password: senha.password,
      email_confirm: true,
    });
    expect(m.rpc).toHaveBeenCalledWith(
      "fn_accept_team_invite",
      expect.objectContaining({ p_user: "novo", p_org: ORG, p_role: "agent" }),
    );
    expect(m.signIn).toHaveBeenCalledWith({ email: "convidada@empresa.test", password: senha.password });
    expect(m.cookie).toHaveBeenCalledWith("active_org", ORG, expect.anything());
    expect(m.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "member.accepted",
        actorUserId: "novo",
        organizationId: ORG,
        metadata: expect.objectContaining({ account_created: true }),
      }),
    );
  });

  it.each([
    ["adulterado", () => `${token()}x`],
    ["expirado", () => token({ exp: Math.floor(Date.now() / 1000) - 10 })],
  ])("token %s não cria usuário nenhum", async (_, t) => {
    await expect(aceitarConviteComContaNova(t(), senha)).resolves.toEqual({ ok: false, error: "invalid_or_expired" });
    expect(m.createUser).not.toHaveBeenCalled();
  });

  it("teto de tentativas barra antes de criar", async () => {
    m.limitado = true;
    await expect(aceitarConviteComContaNova(token(), senha)).resolves.toEqual({ ok: false, error: "rate_limited" });
    expect(m.createUser).not.toHaveBeenCalled();
  });

  it("senha curta ou diferente não cria", async () => {
    for (const s of [{ password: "curta", password_confirm: "curta" }, { ...senha, password_confirm: "outra-senha-qualquer" }]) {
      await expect(aceitarConviteComContaNova(token(), s)).resolves.toEqual({ ok: false, error: "validation_error" });
    }
    expect(m.createUser).not.toHaveBeenCalled();
  });

  it("conta que já existe NUNCA é tocada (o link vale 24h: não pode virar troca de senha)", async () => {
    m.createUser.mockResolvedValue({ data: { user: null }, error: { code: "email_exists", status: 422 } });
    await expect(aceitarConviteComContaNova(token(), senha)).resolves.toEqual({ ok: false, error: "account_exists" });
    expect(m.updateUserById).not.toHaveBeenCalled();
    expect(m.deleteUser).not.toHaveBeenCalled();
    expect(m.signIn).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("convite recusado pelo banco (revogado) desfaz o usuário recém-criado", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    await expect(aceitarConviteComContaNova(token(), senha)).resolves.toEqual({ ok: false, error: "invalid_or_expired" });
    expect(m.deleteUser).toHaveBeenCalledWith("novo");
    expect(m.signIn).not.toHaveBeenCalled();
  });

  it("quem já está logado não cria outra conta por aqui", async () => {
    m.sessao = { id: "alguem" };
    await expect(aceitarConviteComContaNova(token(), senha)).resolves.toEqual({ ok: false, error: "already_authenticated" });
    expect(m.createUser).not.toHaveBeenCalled();
  });
});
