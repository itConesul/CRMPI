# 03 — Testes e provas

Cada teste leva o ID do critério no nome. Teste primeiro, vermelho provado, depois o código.

## Matriz de rastreabilidade
| Requisito | Critério | Nível | Teste (arquivo::nome) | Parte | Evidência (comando) | Status |
|---|---|---|---|---|---|---|
| RF-11 | CA-21 | unitário | - | - | - | pendente |
| RF-11, RNF-11 | CA-22 | invariante | `tests/invariants/mensagens-agendadas-acesso-e-anonimizacao.test.ts::CA-22` | T1 | `pnpm test:db` | provado (local) |
| RF-12 | CA-23 | unitário | - | - | - | pendente |
| RF-13 | CA-24 | unitário | - | - | - | pendente |
| RF-14 | CA-25 | unitário | - | - | - | pendente |
| RF-15 | CA-26 | unitário | - | - | - | pendente |
| RF-16 | CA-27 | unitário | - | - | - | pendente |
| RF-16 | CA-28 | unitário | - | - | - | pendente |
| RF-17 | CA-29 | unitário | - | - | - | pendente |
| RF-18 | CA-30 | unitário | - | - | - | pendente |
| RF-19 | CA-31 | invariante | `tests/invariants/mensagens-agendadas-acesso-e-anonimizacao.test.ts::CA-31` | T1 | `pnpm test:db` | provado (local) |
| RNF-12 | CA-32 | invariante | `scripts/test-db.sh` (instalação e atualização) e `test:shell` | T1 | `pnpm test:db`, `pnpm test:shell` | `test:db` provado (local); `test:shell` no CI |
| RNF-13 | CA-33 | unitário | - | - | - | pendente |
| RF-12, RF-13 | CA-34 | E2E | - | - | - | pendente |
| RF-14 | CA-35 | unitário | - | - | - | pendente |

O CA-27 (duas execuções simultâneas) precisa de banco real para provar a trava; o teste unitário prova a
decisão e o invariante, em `pnpm test:db`, prova que a segunda reivindicação não pega a linha.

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
