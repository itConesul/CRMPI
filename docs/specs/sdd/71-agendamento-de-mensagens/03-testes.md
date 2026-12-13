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
| RNF-12 | CA-32 | invariante | `scripts/test-db.sh` (instalação e atualização) e `test:shell` | T1 | `pnpm test:db`, `pnpm test:shell` | `test:db` provado (local); `test:shell` no CI |
| RNF-13 | CA-33 | unitário | `tests/unit/mensagens-agendadas-disparador.test.ts`, `tests/unit/mensagens-agendadas-rotas.test.ts` | T2 | `pnpm test:unit` | provado (CI) |
| RF-12, RF-13 | CA-34 | E2E | `tests/e2e/mensagem-agendada.spec.ts` | T3 | `pnpm test:e2e` | provado (CI, #296); entrega ao celular não provada |
| RF-14 | CA-35 | unitário | `tests/unit/mensagens-agendadas-disparador.test.ts` | T2 | `pnpm test:unit` | provado (CI) |

O CA-27 (duas execuções simultâneas) precisa de banco real para provar a trava; o teste unitário prova a
decisão e o invariante, em `pnpm test:db`, prova que a segunda reivindicação não pega a linha.

**Pendência declarada (fechamento da #71):** o invariante do CA-27 e o `pnpm test:shell` do `scheduler` não rodaram — pedem Docker e não foram feitos. O CA-27 está provado só no nível da decisão (unitário).

## Prova pela tela
CA-34 em ambiente fresco estilo VPS, chamando o cron como o `scheduler` faz, com evidência em
`.superpowers/evidence/`. Toda spec Playwright nova entra em `.github/workflows/e2e.yml`.

## Gates antes de cada PR de código
- [ ] `pnpm typecheck`
- [ ] `pnpm lint` e `pnpm lint:channels`
- [ ] testes da área; a suíte completa fica com o CI
- [ ] `pnpm test:db` (toca schema e RLS)
- [ ] `pnpm test:shell` (toca o `scheduler`)
- [ ] `pnpm release:conferir`
