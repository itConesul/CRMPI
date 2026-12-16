import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * P1c do piloto: o token `kind = 'runtime'` NUNCA é apresentado a `validateBearerToken`, então o 401 por HTTP não pode derrubar o
 * agente de IA nativo. A cadeia, de ponta a ponta:
 *
 *   `buildMcpTurnTools` (lib/agent-engine/edge/crm/mcp-tools.ts) e `runAgent` (lib/ai/runtime/agent.ts)
 *     → `mintEphemeralToken` grava a linha e devolve `{ id, plaintext, expiresAt }`
 *     → o `plaintext` é DESCARTADO (ninguém o lê: não há Bearer, não há fetch a /api/mcp)
 *     → o `id` vira `apiTokenId`/`actor.api_token_id`, que só servem de FK do audit (`api_audit_log.actor_api_token_id`)
 *     → `pickToolsFromMcp` (lib/ai/runtime/tools.ts) chama o handler DA FERRAMENTA, em processo, com o ator `sistema`.
 *
 * Parte 1 exercita o consumo real (as ferramentas do turno montadas e EXECUTADAS, com `validateBearerToken` armado para explodir).
 * Parte 2 trava a cadeia no código: o único importador de `validateBearerToken` é a rota HTTP.
 */
const inserts: Array<Record<string, unknown>> = [];
const bearerChamado = vi.fn();

vi.mock("@/lib/supabase/admin", () => {
  const chain = (tabela: string): Record<string, unknown> => {
    const c: Record<string, unknown> = {
      insert: (linha: Record<string, unknown>) => {
        if (tabela === "api_tokens") inserts.push(linha);
        return c;
      },
      update: () => c,
      select: () => c,
      eq: () => c,
      single: async () => ({ data: { id: "tok-runtime-1", expires_at: new Date().toISOString() }, error: null }),
      maybeSingle: async () => ({ data: null, error: null }),
      then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(resolve),
    };
    return c;
  };
  return { createAdminClient: () => ({ from: chain, rpc: async () => ({ data: null, error: null }) }) };
});

vi.mock("@/lib/mcp/auth", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@/lib/mcp/auth")),
  validateBearerToken: (...a: unknown[]) => {
    bearerChamado(...a);
    throw new Error("o token do runtime foi apresentado a validateBearerToken");
  },
}));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

import { buildMcpTurnTools } from "@/lib/agent-engine/edge/crm/mcp-tools";

const ORG = "11111111-1111-4111-8111-111111111111";

function supabaseDeLeitura() {
  const q: Record<string, unknown> = {
    select: () => q,
    eq: () => q,
    order: () => q,
    in: () => q,
    is: () => q,
    then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve),
  };
  return { from: () => q };
}

beforeEach(() => {
  inserts.length = 0;
  bearerChamado.mockClear();
});

describe("o runtime nativo usa o token em processo, nunca por HTTP", () => {
  it("monta as ferramentas do turno e EXECUTA uma: o token foi gravado como runtime e validateBearerToken nunca foi chamado", async () => {
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
    const turno = await buildMcpTurnTools(
      { supabase: supabaseDeLeitura() } as never,
      { organizationId: ORG, jobId: "22222222-2222-4222-8222-222222222222" },
      { agentId: "33333333-3333-4333-8333-333333333333", toolIds: ["crm_list_pipelines"], pipelineIds: [] } as never,
      log as never,
    );
    expect(turno, "o turno não montou ferramenta nenhuma").not.toBeNull();
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toMatchObject({ kind: "runtime", created_by: null, organization_id: ORG });

    const ferramenta = turno!.tools.crm_list_pipelines as { execute: (a: unknown, o: unknown) => Promise<unknown> };
    const saida = (await ferramenta.execute({}, { toolCallId: "t1", messages: [] })) as Record<string, unknown>;
    expect(JSON.stringify(saida)).not.toMatch(/validateBearerToken|Missing or malformed|not recognized/i);
    expect(saida).toHaveProperty("pipelines");
    expect(bearerChamado).not.toHaveBeenCalled();
  });
});

describe("a cadeia no código: só a rota HTTP apresenta um Bearer a validateBearerToken", () => {
  const raizes = ["app", "lib", "workers"];
  function arquivos(dir: string): string[] {
    return readdirSync(dir).flatMap((nome) => {
      const caminho = join(dir, nome);
      if (statSync(caminho).isDirectory()) return nome === "node_modules" || nome === ".next" ? [] : arquivos(caminho);
      return /\.(ts|tsx)$/.test(nome) && !/\.test\.tsx?$/.test(nome) ? [caminho] : [];
    });
  }
  const fontes = raizes.flatMap(arquivos).map((f) => ({ f: f.replace(/\\/g, "/"), t: readFileSync(f, "utf8") }));

  it("`validateBearerToken` só é chamado por app/api/mcp/route.ts", () => {
    const usam = fontes.filter(({ t }) => /\bvalidateBearerToken\s*\(/.test(t)).map(({ f }) => f);
    expect(usam.filter((f) => f !== "lib/mcp/auth.ts")).toEqual(["app/api/mcp/route.ts"]);
  });

  it("o runtime nativo não envia o token como Bearer nem chama /api/mcp", () => {
    const runtime = fontes.filter(({ f }) => f.startsWith("lib/ai/runtime/") || f.startsWith("lib/agent-engine/"));
    for (const { f, t } of runtime) {
      expect(t, `${f} chama /api/mcp por HTTP`).not.toMatch(/fetch\([^)]*api\/mcp/);
      expect(t, `${f} lê o plaintext do token efêmero`).not.toMatch(/ephemeral\.plaintext|\.plaintext\b/);
    }
  });
});
