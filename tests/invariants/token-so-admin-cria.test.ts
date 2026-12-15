import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";

import { ESCOPOS_DE_TOKEN_DE_PESSOA } from "../../lib/mcp/escopos";
import { sql } from "./gov-helpers";

/**
 * P1c DO PILOTO · O TOKEN DE API AGE COMO O ADMIN QUE O CRIOU, E SÓ ADMIN CRIA (migration 0275).
 *
 * Decisão do dono (2026-12-15), caminho curto: como só o administrador cria token, todo token de pessoa tem o alcance do admin
 * (a organização inteira), que é o que a matriz de `docs/piloto/hierarquia-e-acesso.md` diz na linha C9. Isso só é verdade
 * ENQUANTO só admin criar. Este arquivo é a trava: se a criação for aberta a gerente, atendente ou leitor, ele reprova e aponta
 * o caminho completo (actor_user_id + pool sob RLS), que NÃO existe ainda.
 *
 * Provas: (1) a função recusa quem não é admin da organização; (2) a rota exige `admin`; (3) escopo só da lista fechada,
 * a mesma de `lib/mcp/escopos.ts`; (4) `kind`: o token do runtime não tem dono e uma pessoa não o cria pela sessão.
 */
const MENSAGEM =
  "token de não-admin exige o caminho completo (actor_user_id + pool sob RLS), ver docs/piloto";

const ORG = "0275aaaa-0000-4000-8000-000000000001";
const OUTRA = "0275bbbb-0000-4000-8000-000000000002";
const ADMIN = "0275aaaa-1111-4000-8000-000000000001";
const GERENTE = "0275aaaa-1111-4000-8000-000000000002";
const AGENTE = "0275aaaa-1111-4000-8000-000000000003";
const LEITOR = "0275aaaa-1111-4000-8000-000000000004";
const EX_ADMIN = "0275aaaa-1111-4000-8000-000000000005";
const ADMIN_DE_FORA = "0275bbbb-1111-4000-8000-000000000001";

function falhaCom(script: string): string {
  try {
    sql(script);
  } catch (e) {
    const err = e as { stderr?: Buffer | string; message?: string };
    return String(err.stderr ?? "") + String(err.message ?? "");
  }
  return "";
}

const como = (user: string, script: string): string =>
  `set role authenticated; select set_config('request.jwt.claims', '{"sub":"${user}"}', false); ${script}`;

let n = 0;
const criar = (dono: string, escopos: string, org = ORG): string => {
  n += 1;
  const prefixo = `dsk_0275_${n}`;
  return `set role service_role; select public.fn_criar_api_token('${org}', '${dono}', '${prefixo}', '${prefixo}', '\\x00'::bytea,
    '${escopos}'::jsonb, null, 'departments', '{}'::uuid[])`;
};

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${ADMIN}', 'p1c-admin@invariant.test'), ('${GERENTE}', 'p1c-gerente@invariant.test'),
      ('${AGENTE}', 'p1c-agente@invariant.test'), ('${LEITOR}', 'p1c-leitor@invariant.test'),
      ('${EX_ADMIN}', 'p1c-ex@invariant.test'), ('${ADMIN_DE_FORA}', 'p1c-fora@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG}', 'p1c-a', 'P1c A', 'P1c A'), ('${OUTRA}', 'p1c-b', 'P1c B', 'P1c B') on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at, revoked_at) values
      ('${ADMIN}', '${ORG}', 'admin', now(), null), ('${GERENTE}', '${ORG}', 'manager', now(), null),
      ('${AGENTE}', '${ORG}', 'agent', now(), null), ('${LEITOR}', '${ORG}', 'viewer', now(), null),
      ('${EX_ADMIN}', '${ORG}', 'admin', now(), now()), ('${ADMIN_DE_FORA}', '${OUTRA}', 'admin', now(), null)
      on conflict do nothing;
  `);
});

describe("0275 · só o administrador cria token", () => {
  it("o admin da organização cria", () => {
    expect(falhaCom(criar(ADMIN, '["mcp:read"]')), MENSAGEM).toBe("");
  });

  it.each([
    ["gerente", GERENTE],
    ["atendente", AGENTE],
    ["leitor", LEITOR],
    ["admin REVOGADO", EX_ADMIN],
    ["admin de OUTRA organização", ADMIN_DE_FORA],
  ])("%s é recusado pela função (42501)", (_nome, dono) => {
    const saida = falhaCom(criar(dono, '["mcp:read"]'));
    expect(saida, MENSAGEM).toMatch(/só o administrador da organização cria token/);
  });

  it("a ROTA exige admin no POST (a função é a segunda trava, não a única)", () => {
    const fonte = readFileSync("app/api/v1/settings/api-tokens/route.ts", "utf8");
    const post = fonte.slice(fonte.indexOf("export async function POST"));
    expect(post, MENSAGEM).toMatch(/requireRole\(\s*"admin"/);
  });
});

describe("0275 · escopos de lista fechada", () => {
  it("todo escopo de `lib/mcp/escopos.ts` a função aceita (a lista é a mesma nos dois lados)", () => {
    for (const escopo of ESCOPOS_DE_TOKEN_DE_PESSOA) {
      expect(falhaCom(criar(ADMIN, JSON.stringify([escopo]))), escopo).toBe("");
    }
  });

  it.each([
    ["texto desconhecido", '["crm:read"]'],
    ["papel do agente publicado", '["mcp:read","role:ai_operator"]'],
    ["marcas do runtime", '["mcp:read","actor:ai_agent"]'],
    ["agent_run", '["mcp:read","agent_run:x"]'],
    ["dois papéis", '["mcp:read","role:agent","role:admin"]'],
    ["lista vazia", "[]"],
    ["não é lista", '"mcp:read"'],
    ["item que não é texto", "[1]"],
  ])("recusa: %s", (_nome, escopos) => {
    expect(falhaCom(criar(ADMIN, escopos))).toMatch(/escopo/);
  });
});

describe("0275 · kind: o token do runtime não é de pessoa", () => {
  it("o runtime nasce sem dono; o token de pessoa sem dono é recusado; kind fora do vocabulário também", () => {
    const base = (kind: string, dono: string): string =>
      `set role service_role; insert into public.api_tokens (organization_id, created_by, name, prefix, token_hash, kind)
       values ('${ORG}', ${dono}, 'k', 'dsk_k_${kind}_${dono === "null" ? "n" : "d"}', '\\x01'::bytea, '${kind}')`;
    expect(falhaCom(base("runtime", "null"))).toBe("");
    expect(falhaCom(base("user", "null"))).toMatch(/api_tokens_dono_conforme_o_tipo/);
    expect(falhaCom(base("outro", `'${ADMIN}'`))).toMatch(/api_tokens_kind_check/);
  });

  it("a sessão do admin NÃO escolhe `kind` (só o servidor grava o runtime)", () => {
    const saida = falhaCom(
      como(
        ADMIN,
        `insert into public.api_tokens (organization_id, created_by, name, prefix, token_hash, kind)
         values ('${ORG}', '${ADMIN}', 's', 'dsk_sessao_kind', '\\x02'::bytea, 'runtime')`,
      ),
    );
    expect(saida).toMatch(/permission denied/);
  });

  it("o token do runtime, na forma EXATA que `mintEphemeralToken` grava (role:ai_operator, actor:ai_agent), entra no banco real e não é o de pessoa", () => {
    // Mesma linha de `lib/ai/runtime/mcp_token.test.ts`: direto em `api_tokens`, nunca por `fn_criar_api_token`.
    const escopos = `'["mcp:read","mcp:write","actor:ai_agent","agent_run:0275","role:ai_operator"]'::jsonb`;
    expect(
      falhaCom(`set role service_role; insert into public.api_tokens (organization_id, kind, created_by, name, prefix, token_hash, scopes, department_scope, expires_at)
        values ('${ORG}', 'runtime', null, 'agent-run:x', 'dsk_run_0275_a', '\\x03'::bytea, ${escopos}, 'departments', now() + interval '5 minutes')`),
    ).toBe("");
    // e a MESMA lista, pela porta de pessoa, é recusada: `role:ai_operator` só existe no token do runtime
    expect(falhaCom(criar(ADMIN, '["mcp:read","mcp:write","actor:ai_agent","role:ai_operator"]'))).toMatch(/escopo/);
  });

  it("o token efêmero do agente é gravado como `runtime`, sem `created_by`, e não procura 'o primeiro usuário da organização'", () => {
    const fonte = readFileSync("lib/ai/runtime/mcp_token.ts", "utf8");
    expect(fonte).toMatch(/kind:\s*"runtime"/);
    expect(fonte).toMatch(/created_by:\s*null/);
    expect(fonte).not.toMatch(/resolveCreatedBy/);
  });

  it("o MCP por HTTP só aceita `kind = 'user'`", () => {
    const fonte = readFileSync("lib/mcp/auth.ts", "utf8");
    expect(fonte).toMatch(/\.kind\s*!==\s*"user"/);
  });
});
