# 03 — Testes e provasundefined | `tests/unit/composer-respostas-rapidas.test.tsx::CA-01` | 2 | `pnpm exec vitest run tests/unit/composer-respostas-rapidas.test.tsx` | provado |undefined | `tests/unit/composer-respostas-rapidas.test.tsx::CA-02` | 2 | `pnpm exec vitest run tests/unit/composer-respostas-rapidas.test.tsx` | provado |undefined | `tests/unit/composer-respostas-rapidas.test.tsx::CA-03` | 2 | `pnpm exec vitest run tests/unit/composer-respostas-rapidas.test.tsx` | provado |undefined | `tests/unit/template-vars.test.ts::CA-04` | 2 | `pnpm exec vitest run tests/unit/template-vars.test.ts` | provado |undefined | `tests/unit/template-vars.test.ts::CA-05` | 2 | `pnpm exec vitest run tests/unit/template-vars.test.ts` | provado |undefined | `tests/unit/composer-respostas-rapidas.test.tsx::CA-15` | 2 | `pnpm exec vitest run tests/unit/composer-respostas-rapidas.test.tsx` | provado |

Cada teste leva o ID do critério no nome. Teste primeiro, vermelho provado, depois o código.

## Matriz de rastreabilidade
| Requisito | Critério | Nível | Teste (arquivo::nome) | Parte | Evidência (comando) | Status |
|---|---|---|---|---|---|---|
| RF-01 | CA-01 | unitário | - | - | - | pendente |
| RF-01 | CA-02 | unitário | - | - | - | pendente |
| RF-01 | CA-03 | unitário | - | - | - | pendente |
| RF-02 | CA-04 | unitário | - | - | - | pendente |
| RF-02 | CA-05 | unitário | - | - | - | pendente |
| RF-01, RF-02 | CA-06 | E2E | - | - | - | pendente |
| RF-03, RNF-01 | CA-07 | unitário | - | - | - | pendente |
| RF-04 | CA-08 | unitário | - | - | - | pendente |
| RF-04 | CA-09 | unitário | - | - | - | pendente |
| RF-04 | CA-10 | unitário | - | - | - | pendente |
| RF-05 | CA-11 | unitário | - | - | - | pendente |
| RF-05 | CA-12 | unitário | - | - | - | pendente |
| RF-04, RF-05 | CA-13 | E2E | - | - | - | pendente |
| RNF-02 | CA-14 | medição | - | - | - | pendente |
| RF-07 | CA-15 | unitário | - | - | - | pendente |
| RF-06 | CA-16 | unitário | - | - | - | pendente |
| RF-06 | CA-17 | unitário | - | - | - | pendente |
| RF-06 | CA-18 | unitário | - | - | - | pendente |
| RF-06 | CA-19 | unitário | - | - | - | pendente |
| RF-06 | CA-20 | unitário | - | - | - | pendente |

## Prova pela tela
CA-06 e CA-13 em ambiente fresco estilo VPS, com evidência em `.superpowers/evidence/`.
Toda spec Playwright nova entra em `.github/workflows/e2e.yml` ou o gate reprova.

## Gates antes de cada PR de código
- [ ] `pnpm typecheck`
- [ ] `pnpm lint` e `pnpm lint:channels`
- [ ] testes da área; a suíte completa fica com o CI
- [ ] `pnpm release:conferir`
