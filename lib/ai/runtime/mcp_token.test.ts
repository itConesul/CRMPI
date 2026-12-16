import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * O caminho que cria o token do runtime nativo continua funcionando depois do P1c (migration 0276): a linha vai DIRETO para
 * `api_tokens` (nunca por `fn_criar_api_token`, que é a porta do token de PESSOA e só aceita a lista fechada de
 * `lib/mcp/escopos.ts`), como `kind = 'runtime'`, sem dono, e com os escopos que o agente usa, `role:ai_operator` inclusive.
 * O invariante `tests/invariants/token-so-admin-cria.test.ts` insere esta mesma forma de linha no banco real.
 */
const inserts: Array<Record<string, unknown>> = [];
const rpcs: string[] = [];

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      insert: (linha: Record<string, unknown>) => {
        inserts.push(linha);
        return { select: () => ({ single: async () => ({ data: { id: "tok-1", expires_at: linha.expires_at }, error: null }) }) };
      },
    }),
    rpc: async (nome: string) => {
      rpcs.push(nome);
      return { data: null, error: null };
    },
  }),
}));

import { mintEphemeralToken } from "./mcp_token";

const ORG = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  inserts.length = 0;
  rpcs.length = 0;
});

describe("mintEphemeralToken — kind runtime, sem dono, sem passar pela função de pessoa", () => {
  it("grava `kind = 'runtime'`, `created_by` nulo e os escopos do agente (role:ai_operator inclusive)", async () => {
    const t = await mintEphemeralToken({ organizationId: ORG, runId: "abcdef12-0000-4000-8000-000000000001" });
    expect(t.id).toBe("tok-1");
    expect(inserts).toHaveLength(1);
    const linha = inserts[0]!;
    expect(linha).toMatchObject({ organization_id: ORG, kind: "runtime", created_by: null, department_scope: "departments" });
    expect(linha.scopes).toEqual(
      expect.arrayContaining(["mcp:read", "mcp:write", "actor:ai_agent", "role:ai_operator", "agent_run:abcdef12-0000-4000-8000-000000000001"]),
    );
  });

  it("não passa por `fn_criar_api_token` (que recusaria `role:ai_operator`) e `readOnly` tira só a escrita", async () => {
    await mintEphemeralToken({ organizationId: ORG, runId: "abcdef12-0000-4000-8000-000000000002", readOnly: true });
    expect(rpcs).not.toContain("fn_criar_api_token");
    expect(inserts[0]!.scopes).not.toContain("mcp:write");
    expect(inserts[0]!.scopes).toContain("role:ai_operator");
  });
});
