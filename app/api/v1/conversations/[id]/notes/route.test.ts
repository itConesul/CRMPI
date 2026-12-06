/**
 * O emissor da menção só avisa quem lê notas (spec #120, RF-4, CA-3): `viewer` não lê nem escreve nota, então o trecho
 * dela não pode sair por push. O teste exercita o POST de verdade (a nota é criada, a menção é emitida em seguida).
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { requireRole } from "@/lib/auth/require-role";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { criarBanco } from "@/tests/helpers/banco-em-memoria";

import { POST } from "./route";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));

const ORG = "22222222-2222-4222-8222-222222222222";
const CONVERSA = "66666666-6666-4666-8666-666666666666";
const AUTOR = "11111111-1111-4111-8111-111111111111";

const membro = (userId: string, role: string, revogado = false) => ({
  organization_id: ORG,
  user_id: userId,
  role,
  revoked_at: revogado ? "2026-11-01T00:00:00Z" : null,
});

const rpc = vi.fn(async (..._a: unknown[]) => ({ error: null }));
const getUserById = vi.fn(async (id: string) => ({
  data: { user: { id, email: `${id}@ex.test`, user_metadata: { full_name: id } } },
}));

function sessao() {
  return {
    from: (tabela: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const c: any = {
        select: () => c,
        eq: () => c,
        insert: () => c,
        maybeSingle: async () => ({ data: { id: CONVERSA }, error: null }),
        single: async () => ({ data: { id: "n-1", conversation_id: CONVERSA, body: "x" }, error: null }),
      };
      void tabela;
      return c;
    },
  };
}

const postar = (body: string) =>
  POST(
    new NextRequest(`http://localhost/api/v1/conversations/${CONVERSA}/notes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body }),
    }),
    { params: Promise.resolve({ id: CONVERSA }) },
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: AUTOR, idioma: "pt-BR", full_name: "Autor" } as never,
    org: { orgId: ORG, name: "Org", role: "agent" },
  });
  vi.mocked(createClient).mockResolvedValue(sessao() as never);
  const banco = criarBanco({
    user_organizations: [
      membro("u-agent", "agent"),
      membro("u-viewer", "viewer"),
      membro("u-manager", "manager"),
      membro("u-revogado", "agent", true),
      membro(AUTOR, "agent"),
    ],
  });
  vi.mocked(createAdminClient).mockReturnValue({
    from: banco.from,
    rpc,
    auth: { admin: { getUserById } },
  } as never);
});

/** O emissor roda sem `await` na rota (a nota já foi criada): espera as promessas pendentes assentarem. */
const assentar = () => new Promise((r) => setTimeout(r, 20));
const destinatarios = () => rpc.mock.calls.map((c) => (c[1] as { p_payload: { to_user_id: string } }).p_payload.to_user_id).sort();

describe("POST /conversations/[id]/notes — a menção", () => {
  it("avisa agent e manager ativos", async () => {
    expect((await postar("@u-agent @u-manager olhem")).status).toBe(201);
    await assentar();
    expect(destinatarios()).toEqual(["u-agent", "u-manager"]);
  });

  it("NÃO emite para `viewer`, que não lê notas (CA-3)", async () => {
    await postar("@u-viewer veja isto");
    await assentar();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("não emite para o revogado nem para o próprio autor", async () => {
    await postar(`@u-revogado @${AUTOR} oi`);
    await assentar();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("não consulta o auth de quem não lê notas (corta a chamada por membro)", async () => {
    await postar("@u-viewer @u-agent oi");
    await assentar();
    expect(getUserById.mock.calls.map((c) => c[0])).not.toContain("u-viewer");
  });
});
