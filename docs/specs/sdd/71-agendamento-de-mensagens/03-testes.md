# 03 — Testes e provas

Cada teste leva o ID do critério no nome. Teste primeiro, vermelho provado, depois o código.

## Matriz de rastreabilidade
| Requisito | Critério | Nível | Teste (arquivo::nome) | Parte | Evidência (comando) | Status |
|---|---|---|---|---|---|---|
| RF-11 | CA-21 | unitário | `tests/unit/mensagens-agendadas-avaliar.test.ts`, `tests/unit/mensagens-agendadas-rotas.test.ts` | T2 | `pnpm test:unit` | provado (CI) |
| RF-11, RNF-11 | CA-22 | invariante | `tests/invariants/mensagens-agendadas-acesso-e-anonimizacao.test.ts::CA-22` | T1 | `pnpm test:db` | provado (local) |
| RF-12 | CA-23 | unitário | `tests/unit/mensagens-agendadas-disparador.test.ts` | T2 | `pnpm test:unit` | provado (CI) |
| RF-13 | CA-24 | unitário | `tests/unit/mensagens-agendadas-rotas.test.ts`, `tests/unit/mensagens-agendadas-tela.test.tsx` | T2, T3 | `pnpm test:unit` | provado (CI) |
| RF-14 | CA-25 | unitário | `tests/unit/mensagens-agendadas-disparador.test.ts` | T2 | `pnpm test:unit` | provado (CI) |
| RF-15 | CA-26 | unitário | `tests/unit/mensagens-agendadas-disparador.test.ts` | T2 | `pnpm test:unit` | provado (CI) |
| RF-16 | CA-27 | unitário | `tests/unit/mensagens-agendadas-disparador.test.ts` | T2 | `pnpm test:unit` | decisão provada (CI); **invariante de banco NÃO escrito** (ver abaixo) |
| RF-16 | CA-28 | unitário | `tests/unit/mensagens-agendadas-disparador.test.ts` | T2 | `pnpm test:unit` | provado (CI) |
| RF-17 | CA-29 | unitário | `tests/unit/mensagens-agendadas-avaliar.test.ts`, `tests/unit/mensagens-agendadas-disparador.test.ts`, `tests/unit/mensagens-agendadas-rotas.test.ts` | T2 | `pnpm test:unit` | provado (CI) |
| RF-18 | CA-30 | unitário | `tests/unit/mensagens-agendadas-avaliar.test.ts` | T2 | `pnpm test:unit` | provado (CI) |
| RF-19 | CA-31 | invariante | `tests/invariants/mensagens-agendadas-acesso-e-anonimizacao.test.ts::CA-31` | T1 | `pnpm test:db` | provado (local) |
| RNF-12 | CA-32 | invariante | `scripts/test-db.sh` (instalação e atualização) e `test:shell` | T1 | `pnpm test:db`, `pnpm test:shell` | provado (CI: jobs `invariants` e `verify`, passo "Kit self-host", verdes na `develop` e na `main`) |
| RNF-13 | CA-33 | unitário | `tests/unit/mensagens-agendadas-disparador.test.ts`, `tests/unit/mensagens-agendadas-rotas.test.ts` | T2 | `pnpm test:unit` | provado (CI) |
| RF-12, RF-13 | CA-34 | E2E | `tests/e2e/mensagem-agendada.spec.ts` | T3 | `pnpm test:e2e` | provado (CI, #296); entrega ao celular não provada |
| RF-14 | CA-35 | unitário | `tests/unit/mensagens-agendadas-disparador.test.ts` | T2 | `pnpm test:unit` | provado (CI) |

O CA-27 (duas execuções simultâneas) está provado no nível da decisão (unitário): o claim é um único
`update ... where status = 'pending'` (`lib/mensagens-agendadas/portas.ts`, `reivindicar`), e só a rodada que
recebe a linha de volta envia. **Não existe invariante de banco** que prove a trava com duas conexões reais.

**Resíduos aceitos no fechamento da #71** (nenhum bloqueia os três aceites do PRD-05):
- **CA-27, sem invariante de banco.** Seria um teste em `tests/invariants/` com duas reivindicações concorrentes sobre a mesma linha. Pede Docker para o `pnpm test:db` e não foi escrito. O risco é baixo: em READ COMMITTED o Postgres reavalia o `where` depois de esperar o lock.
- **CA-34, entrega ao celular não provada.** O e2e usa um receiver HTTP real no lugar do WAHA; falta prova com WAHA e número real.

O `pnpm test:shell` do `scheduler` **rodou**: o `ci.yml` o executa no passo "Kit self-host (bash)" do job `verify`, verde na `develop` (`14209ed`) e na `main` (`4884323`).

## Prova pela tela
CA-34 em ambiente fresco estilo VPS, chamando o cron como o `scheduler` faz, com evidência em
`.superpowers/evidence/`. Toda spec Playwright nova entra em `.github/workflows/e2e.yml`.

## Gates antes de cada PR de código
Provados pelo CI de cada PR (T1 a T3) e pelo CI da `develop` e da `main` (verify, invariants, e2e, perf):
- [x] `pnpm typecheck`
- [x] `pnpm lint` e `pnpm lint:channels`
- [x] testes da área; a suíte completa fica com o CI
- [x] `pnpm test:db` (toca schema e RLS)
- [x] `pnpm test:shell` (toca o `scheduler`)
- [x] `pnpm release:conferir`
