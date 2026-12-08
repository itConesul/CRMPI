# 03 — Testes e provas

## Matriz de rastreabilidade
| Requisito | Critério | Nível | Teste (arquivo::nome) | Parte | Evidência (comando) | Status |
|---|---|---|---|---|---|---|
| RF-01 | CA-01 | unitário | `lib/routing/eligibles.test.ts` | T1 | - | pendente |
| RF-02 | CA-02 | unitário | `lib/routing/eligibles.test.ts` | T1 | - | pendente |
| RF-05 | CA-03 | unitário | `lib/routing/eligibles.test.ts` | T1 | - | pendente |
| RF-06 | CA-04 | unitário | `lib/routing/eligibles.test.ts` | T1 | - | pendente |
| RNF-02 | CA-05 | unitário | `lib/routing/eligibles.test.ts` | T1 | - | pendente |
| RF-01, RF-03 | CA-06 | unitário | - | T2 | - | pendente |
| RF-04 | CA-07 | unitário | `tests/unit/mcp-handoff-assignment.test.ts` | T2 | - | pendente |
| RF-01 | CA-10 | unitário | `lib/routing/eligibles.test.ts` | T1 | - | pendente |
| RF-01 | CA-08 | integração | `tests/invariants/channel-routing.test.ts` | T3 | `pnpm test:db` | pendente |
| RF-03 | CA-09 | integração | `tests/invariants/channel-routing.test.ts` | T3 | `pnpm test:db` | pendente |

Cada teste é visto vermelho antes do código e vermelho de novo sob sabotagem.

## Prova pela tela
Nenhuma tela muda. O comportamento é de servidor e é provado pelo invariante com o distribuidor real.

## Gates antes de cada PR
- [ ] `pnpm typecheck`
- [ ] `pnpm lint` nos arquivos tocados
- [ ] testes das áreas tocadas (suíte completa fica com o CI, declarado no PR)
- [ ] `pnpm release:conferir`
