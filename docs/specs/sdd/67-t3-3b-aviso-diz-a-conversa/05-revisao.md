# 05 — Revisão

## Histórico de decisões
| Data | Quem / onde | O quê | Efeito | Estado |
|---|---|---|---|---|
| 2026-11-27 | Dono, [#67](https://github.com/itConesul/CRMPI/issues/67#issuecomment-7219537234) | **F6-1 (a):** as tabelas "lidas pelas telas, sem `conversation_id`" gravam o `conversation_id`, com backfill e a mesma RLS; o que não der para ligar fica só para `manager`+. Uma tabela por PR | Base desta spec | ✅ decidida |
| 2026-12-01 | Dono (via Sciuba), #67 | A #67 fecha na próxima release com **escopo congelado**; T3.3b é o item 2 do plano e é de Cauan | Esta spec **não propõe feature nova** | ✅ decidida |
| 2026-12-02 | Cauan, ao desenhar a T3.3b — **instrução, e não decisão do dono** | **`lead_notes` segue a regra de lead, sem coluna** (opção (a)): a nota é do contato e pode consolidar notas de várias conversas | `02-design.md` §4; só a T4b muda | ⏳ a confirmar pelo dono |
| 2026-12-02 | Autor | **`demandas` não precisa de coluna** (`demanda_conversas` já liga, n:n). Falta a **P-C** | `02-design.md` §3 | ⏳ P-C é do dono |

## Perguntas abertas (de `02-design.md` §6)
Q-1 (histórico de `handoff` por contato fica `null`), Q-2 (compromisso não resolve pela conversa), Q-3 (recriar a função
de `routing_unassigned` na T6), Q-4 (qual lead rege a nota; **vai à T4b**). Todas com recomendação do autor.

## Resultado da T0
_(a preencher na implementação; a T0 é só leitura e precede qualquer teste.)_

## Aprovação
- [ ] Revisor registrou a aprovação (data, review, SHA).
