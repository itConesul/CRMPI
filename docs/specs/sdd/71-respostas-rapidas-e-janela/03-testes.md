# 03 — Testes e provas

Cada teste leva o ID do critério no nome. Teste primeiro, vermelho provado, depois o código.

## Matriz de rastreabilidade
| Requisito | Critério | Nível | Teste (arquivo::nome) | Parte | Evidência (comando) | Status |
|---|---|---|---|---|---|---|
| RF-01 | CA-01 | unitário | `tests/unit/composer-respostas-rapidas.test.tsx::CA-01` | 2 | `pnpm exec vitest run tests/unit/composer-respostas-rapidas.test.tsx` | provado |
| RF-01 | CA-02 | unitário | `tests/unit/composer-respostas-rapidas.test.tsx::CA-02` | 2 | `pnpm exec vitest run tests/unit/composer-respostas-rapidas.test.tsx` | provado |
| RF-01 | CA-03 | unitário | `tests/unit/composer-respostas-rapidas.test.tsx::CA-03` | 2 | `pnpm exec vitest run tests/unit/composer-respostas-rapidas.test.tsx` | provado |
| RF-02 | CA-04 | unitário | `tests/unit/template-vars.test.ts::CA-04` | 2 | `pnpm exec vitest run tests/unit/template-vars.test.ts` | provado |
| RF-02 | CA-05 | unitário | `tests/unit/template-vars.test.ts::CA-05` | 2 | `pnpm exec vitest run tests/unit/template-vars.test.ts` | provado |
| RF-01, RF-02 | CA-06 | E2E | `tests/e2e/respostas-rapidas-teclado.spec.ts::CA-06` | 2 | `pnpm exec playwright test tests/e2e/respostas-rapidas-teclado.spec.ts` | provado |
| RF-03, RNF-01 | CA-07 | unitário | `app/api/v1/conversations/[id]/templates/route.test.ts::CA-07` | 3 | `pnpm exec vitest run "app/api/v1/conversations/[id]/templates"` | provado |
| RF-04 | CA-08 | unitário | `tests/unit/janela-fechada-modelo-com-variaveis.test.tsx::CA-08` | 3 | `pnpm exec vitest run tests/unit/janela-fechada-modelo-com-variaveis.test.tsx` | provado |
| RF-04 | CA-09 | unitário | `tests/unit/janela-fechada-modelo-com-variaveis.test.tsx::CA-09` | 3 | `pnpm exec vitest run tests/unit/janela-fechada-modelo-com-variaveis.test.tsx` | provado |
| RF-04 | CA-10 | unitário | `tests/unit/janela-fechada-modelo-com-variaveis.test.tsx::CA-10` | 3 | `pnpm exec vitest run tests/unit/janela-fechada-modelo-com-variaveis.test.tsx` | provado |
| RF-05 | CA-11 | unitário | `tests/unit/janela-no-servidor.test.ts::CA-11` | 4 | `pnpm exec vitest run tests/unit/janela-no-servidor.test.ts` | provado |
| RF-05 | CA-12 | unitário | `tests/unit/janela-no-servidor.test.ts::CA-12` | 4 | `pnpm exec vitest run tests/unit/janela-no-servidor.test.ts` | provado |
| RF-04, RF-05 | CA-13 | E2E | `tests/e2e/janela-fechada-so-modelo.spec.ts::CA-13` | 4 | `pnpm exec playwright test tests/e2e/janela-fechada-so-modelo.spec.ts` | provado |
| RNF-02 | CA-14 | medição | `pnpm lint:channels` | 3 | `pnpm lint:channels` | provado |
| RF-07 | CA-15 | unitário | `tests/unit/composer-respostas-rapidas.test.tsx::CA-15` | 2 | `pnpm exec vitest run tests/unit/composer-respostas-rapidas.test.tsx` | provado |
| RF-06 | CA-16 | unitário | `tests/unit/janela-recusa-envios-automaticos.test.ts::CA-16` | 4 | `pnpm exec vitest run tests/unit/janela-recusa-envios-automaticos.test.ts` | provado |
| RF-06 | CA-17 | unitário | `tests/unit/janela-recusa-envios-automaticos.test.ts::CA-17` | 4 | `pnpm exec vitest run tests/unit/janela-recusa-envios-automaticos.test.ts` | provado |
| RF-06 | CA-18 | unitário | `tests/unit/janela-recusa-envios-automaticos.test.ts::CA-18` | 4 | `pnpm exec vitest run tests/unit/janela-recusa-envios-automaticos.test.ts` | provado |
| RF-06 | CA-19 | unitário | `tests/unit/janela-recusa-envios-automaticos.test.ts::CA-19` | 4 | `pnpm exec vitest run tests/unit/janela-recusa-envios-automaticos.test.ts` | provado |
| RF-06 | CA-20 | unitário | `tests/unit/janela-no-servidor.test.ts::CA-20` | 4 | `pnpm exec vitest run tests/unit/janela-no-servidor.test.ts` | provado |

## Prova pela tela
CA-06 e CA-13 em ambiente fresco estilo VPS, com evidência em `.superpowers/evidence/`.
Toda spec Playwright nova entra em `.github/workflows/e2e.yml` ou o gate reprova.

## Gates antes de cada PR de código
Provados pelo CI de cada PR (#277, #278, #281) e pelo CI da `develop` e da `main`:
- [x] `pnpm typecheck`
- [x] `pnpm lint` e `pnpm lint:channels`
- [x] testes da área; a suíte completa fica com o CI
- [x] `pnpm release:conferir`
