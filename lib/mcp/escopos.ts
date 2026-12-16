/**
 * Os escopos que um token de PESSOA pode carregar (P1c do piloto, `docs/piloto/hierarquia-e-acesso.md`).
 *
 * Lista FECHADA: texto fora dela é recusado na criação, nunca ignorado. Antes, `scopesRole` em `auth.ts` devolvia `agent` para
 * qualquer `role:` que não conhecesse, e `role:admin` ou `crm:read` passavam sem que ninguém notasse.
 *
 * Os escopos do token do RUNTIME (`actor:ai_agent`, `agent_run:<id>`, `role:ai_operator`) não estão aqui de propósito: quem os
 * grava é o servidor (`lib/ai/runtime/mcp_token.ts`), numa linha `kind = 'runtime'`, nunca uma pessoa.
 *
 * A mesma lista mora em `public.fn_criar_api_token` (migration 0276). O teste `tests/invariants/token-so-admin-cria.test.ts`
 * passa cada item daqui à função: mudou a lista, mude as duas.
 */
export const ESCOPOS_DE_TOKEN_DE_PESSOA = [
  "mcp:read",
  "mcp:write",
  "role:viewer",
  "role:agent",
  "role:manager",
  "role:admin",
  "contacts:read",
  "contacts:write",
  "leads:read",
  "leads:write",
  "messages:read",
  "messages:write",
  "audit:read",
] as const;

export type EscopoDeTokenDePessoa = (typeof ESCOPOS_DE_TOKEN_DE_PESSOA)[number];
