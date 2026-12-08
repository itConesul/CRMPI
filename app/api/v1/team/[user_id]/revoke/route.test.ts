/**
 * Revogar o membro apaga as inscrições de push dele NAQUELA organização (spec #120, RF-7, CA-4a).
 *
 * ⚠️ DOIS clientes distintos, de propósito. A rota usa o client de SESSÃO, e a policy `push_subscriptions_own`
 * (`user_id = auth.uid()`) faz o `admin` apagar 0 linhas SEM erro (medido). Um cliente falso único deixaria o defeito passar:
 * o `delete` "funcionaria" no mock e não faria nada em produção. Aqui o de sessão devolve 0 linhas, como a RLS, e o teste
 * afirma que o `delete` foi no ADMIN e que a sessão NUNCA tocou `push_subscriptions`.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { requireRole } from "@/lib/auth/require-role";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { criarBanco, type BancoEmMemoria } from "@/tests/helpers/banco-em-memoria";

import { POST } from "./route";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));

const ORG = "22222222-2222-4222-8222-222222222222";
const OUTRA_ORG = "33333333-3333-4333-8333-333333333333";
const ADMIN = "11111111-1111-4111-8111-111111111111";
const ALVO = "44444444-4444-4444-8444-444444444444";
const OUTRO_USUARIO = "55555555-5555-4555-8555-555555555555";

const sub = (id: string, org: string, user: string) => ({ id, organization_id: org, user_id: user, endpoint: `https://x/${id}` });

let admin: BancoEmMemoria;
const sessaoTocou: string[] = [];

/** O client de sessão: lê o vínculo e o atualiza, e QUALQUER `delete` em `push_subscriptions` apaga 0 linhas sem erro (a RLS). */
function sessao() {
  return {
    from: (tabela: string) => {
      sessaoTocou.push(tabela);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const c: any = {
        select: () => c,
        eq: () => c,
        is: () => c,
        delete: () => c,
        maybeSingle: async () => ({ data: { id: "v-1", user_id: ALVO, role: "agent", revoked_at: null }, error: null }),
        update: () => ({ eq: async () => ({ error: null }) }),
        then: (r: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(r),
      };
      return c;
    },
  };
}

const revogar = () =>
  POST(new NextRequest(`http://localhost/api/v1/team/${ALVO}/revoke`, { method: "POST" }), {
    params: Promise.resolve({ user_id: ALVO }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  sessaoTocou.length = 0;
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: ADMIN, idioma: "pt-BR" } as never,
    org: { orgId: ORG, name: "Org", role: "admin" },
  });
  vi.mocked(createClient).mockResolvedValue(sessao() as never);
  admin = criarBanco({
    department_members: [
      { organization_id: ORG, department_id: "d-1", user_id: ALVO },
      { organization_id: OUTRA_ORG, department_id: "d-2", user_id: ALVO },
      { organization_id: ORG, department_id: "d-1", user_id: OUTRO_USUARIO },
    ],
    user_pipeline_access: [
      { organization_id: ORG, pipeline_id: "p-1", user_id: ALVO },
      { organization_id: OUTRA_ORG, pipeline_id: "p-2", user_id: ALVO },
      { organization_id: ORG, pipeline_id: "p-1", user_id: OUTRO_USUARIO },
    ],
    manager_units: [
      { organization_id: ORG, unit_id: "u-1", user_id: ALVO },
      { organization_id: OUTRA_ORG, unit_id: "u-2", user_id: ALVO },
      { organization_id: ORG, unit_id: "u-1", user_id: OUTRO_USUARIO },
    ],
    push_subscriptions: [
      sub("s-alvo-1", ORG, ALVO),
      sub("s-alvo-2", ORG, ALVO),
      sub("s-alvo-outra-org", OUTRA_ORG, ALVO),
      sub("s-outro-usuario", ORG, OUTRO_USUARIO),
    ],
  });
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
});

describe("POST /api/v1/team/[user_id]/revoke — as inscrições de push", () => {
  it("apaga as inscrições do membro NESTA organização, e só elas", async () => {
    const r = await revogar();
    expect(r.status).toBe(200);
    expect(admin.tabelas.push_subscriptions!.map((l) => l.id).sort()).toEqual(["s-alvo-outra-org", "s-outro-usuario"]);
  });

  it("o delete é no client ADMIN, com a organização do cookie e o usuário do caminho", async () => {
    await revogar();
    const del = admin.operacoes.find((o) => o.tabela === "push_subscriptions" && o.op === "delete");
    expect(del).toBeDefined();
    expect(del!.filtros).toEqual(
      expect.arrayContaining([
        { tipo: "eq", coluna: "organization_id", valor: ORG },
        { tipo: "eq", coluna: "user_id", valor: ALVO },
      ]),
    );
  });

  it("o client de SESSÃO nunca toca push_subscriptions (com ele a policy apaga 0 linhas sem erro)", async () => {
    await revogar();
    expect(sessaoTocou).not.toContain("push_subscriptions");
  });
});

describe("acesso por funil e gerente por unidade (spec 263)", () => {
  it("revogar apaga os acessos de funil e de unidade do membro NESTA organização, e só os dele", async () => {
    expect((await revogar()).status).toBe(200);
    expect(admin.tabelas.user_pipeline_access).toEqual([
      { organization_id: OUTRA_ORG, pipeline_id: "p-2", user_id: ALVO },
      { organization_id: ORG, pipeline_id: "p-1", user_id: OUTRO_USUARIO },
    ]);
    expect(admin.tabelas.manager_units).toEqual([
      { organization_id: OUTRA_ORG, unit_id: "u-2", user_id: ALVO },
      { organization_id: ORG, unit_id: "u-1", user_id: OUTRO_USUARIO },
    ]);
  });
});

describe("vínculos de setor (#67, T5b)", () => {
  it("revogar apaga os vínculos do membro NESTA organização, e só os dele", async () => {
    expect((await revogar()).status).toBe(200);
    expect(admin.tabelas.department_members).toEqual([
      { organization_id: OUTRA_ORG, department_id: "d-2", user_id: ALVO },
      { organization_id: ORG, department_id: "d-1", user_id: OUTRO_USUARIO },
    ]);
  });
});
