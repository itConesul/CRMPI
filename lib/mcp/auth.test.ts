import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * T3.6 / T2 (`docs/specs/sdd/67-t3-6-mcp-com-departamento/`): o ator de visibilidade do MCP por HTTP sai da LINHA do token.
 *
 *  - CA-5: `actor:ai_agent` (ou qualquer `role:`) digitado nos `scopes` NÃO isenta: o ator é `token`, com o alcance do banco;
 *  - CA-4 (lado do banco): `department_scope = 'organization'` é a empresa inteira; `departments` leva os setores vinculados,
 *    e lista vazia é "só o sem setor", nunca a empresa inteira;
 *  - CA-7: erro ao ler o alcance RECUSA a chamada (falha fechada), e valor de escopo desconhecido também.
 */

const ORG = "11111111-1111-4111-8111-111111111111";
const TOKEN_ID = "22222222-2222-4222-8222-222222222222";
const SETOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SETOR_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

interface Cenario {
  linha: Record<string, unknown> | null;
  erroDaLinha?: string;
  vinculos?: Array<{ department_id: string }>;
  erroDosVinculos?: string;
}
let cenario: Cenario;
const consultas: Array<{ tabela: string; filtros: Record<string, unknown> }> = [];

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from(tabela: string) {
      const filtros: Record<string, unknown> = {};
      const b: Record<string, unknown> = {
        select: () => b,
        eq: (col: string, val: unknown) => {
          filtros[col] = val;
          return b;
        },
        update: () => b,
        maybeSingle: async () => {
          consultas.push({ tabela, filtros });
          return cenario.erroDaLinha
            ? { data: null, error: { message: cenario.erroDaLinha } }
            : { data: cenario.linha, error: null };
        },
        // `select(...).eq(...).eq(...)` sem `maybeSingle` (vínculos) e `update(...).eq(...).then(...)` (last_used_at).
        then: (resolve: (v: unknown) => unknown) => {
          consultas.push({ tabela, filtros });
          return Promise.resolve(
            tabela === "api_token_departments"
              ? cenario.erroDosVinculos
                ? { data: null, error: { message: cenario.erroDosVinculos } }
                : { data: cenario.vinculos ?? [], error: null }
              : { data: null, error: null },
          ).then(resolve);
        },
      };
      return b;
    },
  }),
}));

import { McpAuthError, validateBearerToken } from "./auth";

function linha(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: TOKEN_ID,
    organization_id: ORG,
    scopes: ["mcp:read", "role:manager"],
    revoked_at: null,
    expires_at: null,
    department_scope: "departments",
    kind: "user",
    ...extra,
  };
}
const BEARER = "Bearer dsk_abcdef";

beforeEach(() => {
  cenario = { linha: linha() };
  consultas.length = 0;
});

describe("validateBearerToken — o ator de visibilidade", () => {
  it("empresa inteira: ator `token` com alcance `organizacao`, sem ler vínculo nenhum", async () => {
    cenario = { linha: linha({ department_scope: "organization" }) };
    const r = await validateBearerToken(BEARER);
    expect(r.visibilidade).toEqual({ tipo: "token", tokenId: TOKEN_ID, organizationId: ORG, alcance: "organizacao" });
    expect(consultas.some((c) => c.tabela === "api_token_departments")).toBe(false);
  });

  it("departamentos: leva os setores vinculados, lidos pela organização E pelo token", async () => {
    cenario = { linha: linha(), vinculos: [{ department_id: SETOR_A }, { department_id: SETOR_B }] };
    const r = await validateBearerToken(BEARER);
    expect(r.visibilidade).toEqual({
      tipo: "token", tokenId: TOKEN_ID, organizationId: ORG, alcance: { setores: [SETOR_A, SETOR_B] },
    });
    const leitura = consultas.find((c) => c.tabela === "api_token_departments");
    expect(leitura?.filtros).toEqual({ organization_id: ORG, api_token_id: TOKEN_ID });
  });

  it("departamentos sem nenhum vínculo: lista VAZIA (só o sem setor), nunca a empresa inteira", async () => {
    cenario = { linha: linha(), vinculos: [] };
    const r = await validateBearerToken(BEARER);
    expect(r.visibilidade).toMatchObject({ tipo: "token", alcance: { setores: [] } });
  });

  it("CA-5: `actor:ai_agent` e `role:admin` digitados nos scopes NÃO isentam nem ampliam", async () => {
    cenario = {
      linha: linha({ scopes: ["mcp:read", "mcp:write", "actor:ai_agent", "role:admin", "agent_run:fake"] }),
      vinculos: [{ department_id: SETOR_A }],
    };
    const r = await validateBearerToken(BEARER);
    expect(r.role).toBe("admin"); // o papel decide o que ele PODE FAZER...
    expect(r.visibilidade.tipo).toBe("token"); // ...e não o que ele VÊ
    expect(r.visibilidade).toMatchObject({ alcance: { setores: [SETOR_A] } });
  });
});

describe("validateBearerToken — token do runtime não age por HTTP (P1c do piloto)", () => {
  it("`kind = 'runtime'` é recusado com 401, sem ler o alcance", async () => {
    cenario = { linha: linha({ kind: "runtime", scopes: ["mcp:read", "mcp:write", "actor:ai_agent", "role:ai_operator"] }) };
    await expect(validateBearerToken(BEARER)).rejects.toMatchObject({ httpStatus: 401 });
    expect(consultas.some((c) => c.tabela === "api_token_departments")).toBe(false);
  });

  it("`kind` ausente ou desconhecido também recusa (falha fechada)", async () => {
    for (const valor of [undefined, null, "", "admin"]) {
      cenario = { linha: linha({ kind: valor }) };
      await expect(validateBearerToken(BEARER)).rejects.toMatchObject({ httpStatus: 401 });
    }
  });
});

describe("validateBearerToken — falha fechada (CA-7)", () => {
  it("erro ao ler os vínculos recusa a chamada com 500", async () => {
    cenario = { linha: linha(), erroDosVinculos: "boom" };
    await expect(validateBearerToken(BEARER)).rejects.toMatchObject({ httpStatus: 500 });
    await expect(validateBearerToken(BEARER)).rejects.toBeInstanceOf(McpAuthError);
  });

  it("`department_scope` desconhecido ou ausente recusa: nunca vira empresa inteira", async () => {
    for (const valor of ["tudo", null, undefined, ""]) {
      cenario = { linha: linha({ department_scope: valor }) };
      await expect(validateBearerToken(BEARER)).rejects.toMatchObject({ httpStatus: 500 });
    }
  });

  it("token revogado segue recusado ANTES de qualquer leitura de alcance", async () => {
    cenario = { linha: linha({ revoked_at: "2026-01-01T00:00:00Z" }) };
    await expect(validateBearerToken(BEARER)).rejects.toMatchObject({ httpStatus: 401 });
    expect(consultas.some((c) => c.tabela === "api_token_departments")).toBe(false);
  });
});
