# 03 — Testes e provas

## Matriz de rastreabilidade
| Requisito | Critério | Nível | Teste (arquivo::nome) | Parte | Evidência (comando) | Status |
|---|---|---|---|---|---|---|
| RF-01 | CA-01 | unitário | `tests/unit/inbox-abas-do-ciclo.test.tsx::CA-01` | T1 | `pnpm exec vitest run tests/unit/inbox-abas-do-ciclo.test.tsx` | provado (local) |
| RF-01 | CA-02 | unitário | `tests/unit/inbox-abas-do-ciclo.test.tsx::CA-02` | T1 | `pnpm exec vitest run tests/unit/inbox-abas-do-ciclo.test.tsx` | provado (local) |
| RF-02 | CA-03 | unitário | `tests/unit/inbox-abas-do-ciclo.test.tsx::CA-03` | T1 | `pnpm exec vitest run tests/unit/inbox-abas-do-ciclo.test.tsx` | provado (local) |
| RF-03 | CA-04 | unitário | `tests/unit/inbox-abas-do-ciclo.test.tsx::CA-04` | T1 | `pnpm exec vitest run tests/unit/inbox-abas-do-ciclo.test.tsx` | provado (local) |
| RF-04 | CA-05 | unitário | `tests/unit/inbox-finalizar-e-arquivar.test.tsx::CA-05` | T2 | `pnpm exec vitest run tests/unit/inbox-finalizar-e-arquivar.test.tsx` | provado (local) |
| RF-05, RF-06 | CA-06 | E2E | `tests/e2e/encerramento-atendimento.spec.ts::CA-06, CA-15 e CA-16` | T2 | `playwright test tests/e2e/encerramento-atendimento.spec.ts` | provado (local) |
| RF-06 | CA-07 | unitário | `tests/unit/inbox-finalizar-e-arquivar.test.tsx::CA-07` | T2 | `pnpm exec vitest run tests/unit/inbox-finalizar-e-arquivar.test.tsx` | provado (local) |
| RF-07 | CA-08 | integração | `tests/invariants/service-boundary.test.ts::antigo/igual/outbound não reabre…` (existia) + `PRD-06 · reabertura de finalizada e arquivada (CA-08)` (5 casos: `closed`/`resolved`/`archived`, com e sem dono, com departamento) | T3 | `bash scripts/test-db.sh tests/invariants/service-boundary.test.ts` | provado (local, 11/12: 19/19; as duas sabotagens abaixo reprovam) |
| RF-07 | CA-09 | E2E | `tests/e2e/encerramento-atendimento.spec.ts::fechar canal preserva demanda, desfecho explícito e nova entrada volta à fila` (existe; sem código novo) | T3 | `playwright test tests/e2e/encerramento-atendimento.spec.ts` | provado (CI; local 11/12: 3/3) |
| RF-08 | CA-10 | unitário | `tests/unit/etiqueta-cores.test.ts` (contraste de cada cor da paleta ≥ 4,5:1), `app/api/v1/conversation-tags/route.test.ts::cor fora da paleta é recusada com 422…` | T4 | `pnpm exec vitest run tests/unit/etiqueta-cores.test.ts app/api/v1/conversation-tags/route.test.ts` | provado (local, 11/12) |
| RF-09, RNF-02 | CA-11 | unitário | `app/api/v1/conversation-tags/route.test.ts::PUT — quem grava (CA-11)` (manager+ grava; `agent` e `viewer` levam 403; as demais chaves de `settings` ficam; auditoria com antes e depois) | T4 | `pnpm exec vitest run app/api/v1/conversation-tags/route.test.ts` | provado (local, 11/12) |
| RNF-01 | CA-12 | unitário | `app/api/v1/conversation-tags/route.test.ts::CA-12…` (a lista gravada continua sendo texto e o schema antigo a lê inteira) | T4 | `pnpm exec vitest run app/api/v1/conversation-tags/route.test.ts` | provado (local, 11/12) |
| RF-08, RF-09 | (tela da T4) | unitário + E2E | `app/app/settings/atendimento/_etiquetas.test.tsx`; `tests/e2e/etiquetas-do-atendimento.spec.ts` (gerente inclui, pinta, salva; resto de `settings` fica; prévia ≥ 4,5:1; cabe em 390 px) | T4 | `playwright test tests/e2e/etiquetas-do-atendimento.spec.ts` | provado (local, 11/12: build de produção, 3/3; prévia a 6,70:1; cabe em 390 px) |
| RF-10 | CA-13 | unitário | `tests/unit/etiqueta-cor-nas-conversas.test.tsx` (lista e painel lateral: fundo = a cor da paleta, texto calculado; sem cor, nenhum estilo; a do contato não herda; Q-4) | T5 | `pnpm exec vitest run tests/unit/etiqueta-cor-nas-conversas.test.tsx` | provado (local, 11/12; 3 sabotagens reprovam) |
| RNF-03 | CA-16 | E2E (medição) | `tests/e2e/encerramento-atendimento.spec.ts::CA-06, CA-15 e CA-16` | T2b | `playwright test tests/e2e/encerramento-atendimento.spec.ts` | provado (local, 11/12: build de produção, 1280×720 e 390×844; sem o fix a spec reprova com 3 abas cortadas) |
| RF-09, RF-10 | CA-14 | E2E | `tests/e2e/etiquetas-do-atendimento.spec.ts::CA-14…` (o gerente cria "urgente" azul pela tela; o atendente a aplica pelo painel; a lista mostra `rgb(29, 78, 216)` com texto branco) | T5 | `playwright test tests/e2e/etiquetas-do-atendimento.spec.ts` | provado (local, 11/12: 4/4, build de produção) |
| RNF-03 | CA-15 | E2E (medição) | `tests/e2e/encerramento-atendimento.spec.ts::CA-06 e CA-15` | T2 | `playwright test tests/e2e/encerramento-atendimento.spec.ts` | provado (local) |

**CA-08 e CA-09** vigiam comportamento que já existe: não há "vermelho antes". A prova de que o teste
vigia é a sabotagem (retirar a reabertura num banco descartável e ver reprovar). Se um deles não cobrir
o critério por inteiro, o caso que falta é acrescentado ali.

### Medido antes da aprovação (2026-12-08, `369f093`)
| Sabotagem | `service-boundary.test.ts` |
|---|---|
| `fn_service_inbound` nunca reabre | reprova |
| só a arquivada deixa de reabrir | **passa** |
| as duas travas que soltam o dono desligadas | **passa** |

### Medido depois da T3 (2026-12-11, `develop` em `14209ed` + os 5 casos novos)
| Sabotagem (no `baseline.sql`, restaurado com `cmp`) | `service-boundary.test.ts` |
|---|---|
| nada sabotado | 19/19 passam |
| só a arquivada deixa de reabrir (`fn_service_inbound`) | **reprova**: 2 casos (`archived`, com e sem dono) |
| as duas travas que soltam o dono desligadas (`fn_service_inbound` e `fn_service_stamp_status`) | **reprova**: 3 casos (`closed`, `resolved` e `archived`, os três com dono) |

Com a reabertura desligada, `encerramento-atendimento.spec.ts` reprova. Uma sonda temporária confirmou
que o produto reabre a arquivada e solta o dono; a falta é de teste. O departamento não foi exercitado.

## Prova pela tela
CA-06, CA-14 e CA-15 em ambiente fresco, com os envs opcionais ausentes. Evidência em
`.superpowers/evidence/`. Jornada nova no `docs/testing/user-journey-map.md`.

## Gates antes de cada PR
- [ ] `pnpm typecheck`
- [ ] `pnpm lint` nos arquivos tocados
- [ ] testes das áreas tocadas (suíte completa fica com o CI, declarado no PR)
- [ ] `pnpm release:conferir`
