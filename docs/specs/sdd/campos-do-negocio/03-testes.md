# 03 — Testes

| Requisito | CA | Tipo | Onde | Tarefa | Estado |
|---|---|---|---|---|---|
| RF-2, RF-3 | CA-1 | E2E pela tela | `tests/e2e/campos-do-negocio.spec.ts` | T4 | pendente |
| RF-1 | CA-2 | E2E | idem | T4 | pendente |
| RF-4 | CA-3 | unitário Zod + invariante do `check` | `lib/schemas/leads.campos.test.ts`, `tests/invariants/campos-do-negocio.test.ts` | T1 | pendente |
| RF-7 | CA-4 | e2e com receiver HTTP real | `tests/e2e/campos-do-negocio-captura.spec.ts` | T3 | pendente |
| RF-7 | CA-5 | e2e/ambiente fresco sem envs opcionais | idem | T3 | pendente |
| RF-6 | CA-6 | unitário da rota | `app/api/v1/leads/route.campos.test.ts` | T2 | pendente |
| RF-6 | CA-7 | unitário do MCP | `lib/mcp/...campos.test.ts` | T2 | pendente |
| RF-8 | CA-8 | unitário do import | `app/api/v1/leads/import/route.campos.test.ts` | T3 | pendente |
| RNF-2 | CA-9 | `pnpm test:db` (install + update com negócios antigos) | `scripts/test-db.sh` | T1 | pendente |
| RNF-3 | CA-10 | invariante de visibilidade com 2 unidades | `tests/invariants/campos-do-negocio-visibilidade.test.ts` | T2 | pendente |

Sabotagens: (1) sem o `check` do indicador, CA-3 reprova; (2) filtro lido com cliente administrativo, CA-10 reprova;
(3) `person_type` fora de `pf|pj` aceito pela rota, CA-6 reprova.
Invariante banco×TypeScript atualizado para `person_type`. E2E em ambiente fresco (baseline pg15, `bootstrap-owner`,
`next build` + `next start`, sem envs opcionais), evidência em `.superpowers/evidence/`.
