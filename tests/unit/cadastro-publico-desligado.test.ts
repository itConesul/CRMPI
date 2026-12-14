/**
 * Não existe cadastro público (decisão do dono: o sistema é de UMA empresa e está na web). Contas nascem por convite; a
 * primeira vem do `bootstrap-owner`. Aqui ficam as travas que não dependem de provedor no ar: a configuração do provedor,
 * o kit que configura o projeto Supabase e o código que antes cadastrava.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  usuario: { id: "u1", email: "x@y.test", user_metadata: {} } as Record<string, unknown>,
  vinculo: null as { organization_id: string } | null,
  audit: vi.fn(async () => undefined),
  inserts: vi.fn(),
}));

vi.mock("@/lib/audit", () => ({ audit: m.audit }));
vi.mock("@/lib/env", () => ({ env: { NEXT_PUBLIC_APP_URL: "https://crm.exemplo.com.br" } }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { verifyOtp: async () => ({ data: { user: m.usuario }, error: null }) } }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const q = {
      select: () => q,
      eq: () => q,
      is: () => q,
      limit: () => q,
      insert: m.inserts,
      maybeSingle: async () => ({ data: m.vinculo, error: null }),
    };
    return { from: () => q };
  },
}));

import { GET } from "@/app/auth/confirm/route";

const raiz = path.resolve(__dirname, "../..");
const ler = (p: string) => readFileSync(path.join(raiz, p), "utf8");
const destino = async () => {
  const res = await GET(new NextRequest("https://crm.exemplo.com.br/auth/confirm?token_hash=a&type=signup"));
  return new URL(res.headers.get("location")!).pathname;
};

beforeEach(() => {
  m.vinculo = null;
  m.audit.mockClear();
  m.inserts.mockClear();
});

describe("o provedor recusa cadastro", () => {
  it("supabase/config.toml: [auth] enable_signup = false, e o login por e-mail continua ligado", () => {
    const toml = ler("supabase/config.toml");
    const secao = (nome: string) => toml.split(`\n[${nome}]\n`)[1]!.split("\n[")[0]!;
    expect(secao("auth")).toMatch(/^enable_signup = false\b/m);
    // `false` aqui desligaria o LOGIN por e-mail, não só o cadastro.
    expect(secao("auth.email")).toMatch(/^enable_signup = true\b/m);
  });

  it("o kit grava disable_signup no projeto Supabase", () => {
    expect(ler("setup-kit/marca-emails.sh")).toMatch(/\\"disable_signup\\": true/);
  });
});

describe("/auth/confirm não abre organização", () => {
  it("sem convite e sem vínculo: audita a recusa, não grava nada e explica", async () => {
    expect(await destino()).toBe("/get-started");
    expect(m.inserts).not.toHaveBeenCalled();
    expect(m.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "auth.signup_provision_recusado", metadata: { motivo: "sem_convite" } }),
    );
  });

  it("quem já tem organização (troca de e-mail, link antigo) entra, sem recusa", async () => {
    m.vinculo = { organization_id: "o1" };
    expect(await destino()).toBe("/app");
    expect(m.audit).not.toHaveBeenCalled();
  });
});

describe("o código do cadastro público saiu", () => {
  it.each([
    "app/actions/auth/signUp.ts",
    "app/actions/auth/recoverOrganization.ts",
    "components/auth/SignupForm.tsx",
    "components/auth/RecoverOrganizationForm.tsx",
    "lib/auth/provision.ts",
  ])("%s não existe", (arquivo) => {
    expect(existsSync(path.join(raiz, arquivo))).toBe(false);
  });

  it("nenhum código chama signUp/signInWithOtp/OAuth, e o login não aponta para /signup", () => {
    const ruins: string[] = [];
    const varre = (dir: string) => {
      for (const e of readdirSync(path.join(raiz, dir), { withFileTypes: true })) {
        const p = `${dir}/${e.name}`;
        if (e.isDirectory()) varre(p);
        else if (/\.tsx?$/.test(e.name) && !/\.test\./.test(e.name)) {
          if (/auth\.(signUp|signInWithOtp|signInWithOAuth)\(|href=["'{`]+\/signup/.test(ler(p))) ruins.push(p);
        }
      }
    };
    ["app", "components", "lib", "hooks", "workers"].forEach(varre);
    expect(ruins).toEqual([]);
  });
});
