# 05 — Revisão

## Histórico de decisões
| Data | Quem / onde | O quê | Efeito | Estado |
|---|---|---|---|---|
| 2026-11-27 | Dono, [#67](https://github.com/itConesul/CRMPI/issues/67#issuecomment-7219537234) | **F6-1 (a):** as tabelas "lidas pelas telas, sem `conversation_id`" gravam o `conversation_id`, com backfill e a mesma RLS; o que não der para ligar fica só para `manager`+. Uma tabela por PR | Base desta spec | ✅ decidida |
| 2026-12-01 | Dono (via Sciuba), #67 | A #67 fecha na próxima release com **escopo congelado**; T3.3b é o item 2 do plano e é de Cauan | Esta spec **não propõe feature nova** | ✅ decidida |
| 2026-12-02 | Cauan, ao desenhar a T3.3b — instrução | **`lead_notes` segue a regra de lead, sem coluna** (opção (a)): a nota é do contato e pode consolidar notas de várias conversas | `02-design.md` §4; só a T4b muda | ✅ **confirmada pelo dono em 2026-12-02** (linha abaixo): deixou de ser só instrução |
| 2026-12-02 | Autor | **`demandas` não precisa de coluna** (`demanda_conversas` já liga, n:n). Falta a **P-C** | `02-design.md` §3 | ⏳ **P-C segue do dono**: o comentário de 2026-12-02 abaixo **não** a responde |
| 2026-12-02 | Sciuba, no [review do #194 em `34e6122`](https://github.com/itConesul/CRMPI/pull/194#pullrequestreview-6151692460): **correção do revisor** | A numeração da migration estava velha (`02-design.md` §2.1 dizia que a última era a `0247`, e a `0248` já era do #193). A da T2 é a próxima livre na hora; a da T6 diz só "o próximo livre depois da da T2" | `02-design.md` §2.1 e `04-tarefas.md` (T2, T6) | ✅ feita em `66e429c`; o número seguiu mudando (`2dd07f8`: `0250`, porque a `0249` é do #198, aberto) e **não deve ser fixado de novo** |
| 2026-12-02 | Sciuba, no [#194](https://github.com/itConesul/CRMPI/pull/194#issuecomment-7347230821) — **decisões do dono** | **Q-1:** aceita, o histórico de `handoff` por contato fica `null` e vai só a `manager`+ quando a T4b chegar. **Q-2:** aceita, os avisos `appointment_*` seguem a regra de `calendar_appointments` na T4b. **Q-3:** aceita, a função SQL de `routing_unassigned` é recriada na T6 da própria T3.3b, com migration própria. **Q-4:** aceita, `lead_notes` não ganha coluna e a regra dela fica para a T4b | `02-design.md` §6 (Q-1 a Q-4 respondidas), §4 (`lead_notes`) e `04-tarefas.md` (T6 **entra**, não depende mais de aprovação) | ✅ 2026-12-02 |

## Perguntas de `02-design.md` §6
| ID | Resposta | Onde vale |
|---|---|---|
| Q-1 | **Aceita.** Histórico de `handoff` por contato fica `null` | T2 (o backfill não resolve `ref_kind='contact'`) e T4b (`manager`+) |
| Q-2 | **Aceita.** `appointment_*` seguem `calendar_appointments` | Fora de `AVISOS_DE_CONVERSA`; regra na T4b |
| Q-3 | **Aceita.** Recriar a função de `routing_unassigned` na **T6** | `04-tarefas.md` T6 deixa de ser condicional |
| Q-4 | **Aceita.** `lead_notes` sem coluna, regra na T4b. **Qual lead rege a nota de um contato com vários leads segue em aberto e é problema da T4b**, não desta spec | T4b |

Nenhuma pergunta desta spec resta aberta para a **T3.3b**. A **P-C** (`demandas`) continua com o dono e bloqueia só a policy de
`demandas` na T4b.

## Resultado da T0
_(a preencher na implementação; a T0 é só leitura e precede qualquer teste.)_

## Aprovação
- [ ] Revisor registrou a aprovação (data, review, SHA).
