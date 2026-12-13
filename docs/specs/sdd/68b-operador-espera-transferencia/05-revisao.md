# 05 — Revisão e aprovação

## Decisões
| Data | Pergunta / mudança | Decisão | Quem |
|---|---|---|---|
| 2026-12-08 | D1: recorte | Spec A só distribuição por departamento; spec B o restante da #68 | cMoreiraSul |
| 2026-12-11 | Medição em `14209ed`: o motivo da transferência já vai para a timeline | RF-11 vira só prova; a issue estava desatualizada | spec |
| 2026-12-11 | Medição: o `agent` não tem como ficar Online (só a Equipe, para gerente) | Entra como T1, `[P0]` | spec |
| 2026-12-11 | Q-1 a Q-5 | Recomendações em `01-requisitos.md`, a confirmar no review | recomendação da spec |
| 2026-12-13 | Q-1: transferir para setor | **Função atômica no banco**, não as duas gravações com desfazer. A troca de setor e a liberação do dono acontecem numa transação só; um estado parcial (setor novo com dono antigo) seria furo de visibilidade, e o produto prioriza a visibilidade organização → unidade → departamento. **Diverge da recomendação da spec.** Consequência: a T3 passa a exigir migration + apêndice no `baseline.sql` + proposta de schema aprovada na #68, e o RNF-01 ("sem schema") deixa de valer para a T3. T1 e T2 seguem sem schema | Sciuba (dono do produto) |
| 2026-12-13 | Q-2: limiares da espera | 5 e 15 min fixos, constantes nomeadas no código; configurável só quando alguém pedir | Sciuba (dono do produto) |
| 2026-12-13 | Q-3: detector de inatividade | Fora desta entrega | Sciuba (dono do produto) |
| 2026-12-13 | Q-4: quem conta na espera | Só conversa com humano no comando (ou na Fila) | Sciuba (dono do produto) |
| 2026-12-13 | Q-5: opção de setor com isolamento desligado | A opção some | Sciuba (dono do produto) |

## Comentários de review
| Data | Revisor | Comentário | Resolução |
|---|---|---|---|

## Aprovação
- [x] **Aprovada por:** Sciuba (dono do produto) em 2026-12-13 — implementação liberada
