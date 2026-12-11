# 05 — Revisão e aprovação

## Decisões
| Data | Pergunta / mudança | Decisão | Quem |
|---|---|---|---|
| 2026-12-07 | Q-1: o cliente escreve antes do horário | Cancelar e avisar | cMoreiraSul; confirmado por Sciuba (dono do produto) em 2026-12-08 |
| 2026-12-07 | Q-2: canal oficial, depois do fim da janela | Recusar o agendamento | cMoreiraSul; confirmado por Sciuba (dono do produto) em 2026-12-08 |
| 2026-12-07 | Q-3: horário fora da janela do número | Recusar e sugerir a próxima abertura | cMoreiraSul; confirmado por Sciuba (dono do produto) em 2026-12-08 |
| 2026-12-07 | Q-4: autor saiu ou virou `viewer` | Não enviar e avisar | cMoreiraSul; confirmado por Sciuba (dono do produto) em 2026-12-08 |
| 2026-12-07 | Q-4, completada após o review: o autor deixa de ver a conversa | Não enviar e avisar | cMoreiraSul |

## Aprovação do schema (#71)
- [x] **Aprovado por:** Sciuba (dono do produto) em 2026-12-08, com Q-1 a Q-4 como estão — [comentário na #71](https://github.com/itConesul/CRMPI/issues/71#issuecomment-7521973139)

## Comentários de review
| Data | Revisor | Comentário | Resolução |
|---|---|---|---|
| 2026-12-07 | Sciuba | O disparador usa cliente admin: exigir que o autor ainda veja a conversa, com critério para a transferida, e unidades no CA-22 | Atendido (RF-14, CA-22, CA-35). Uso `carregarAtores` no lugar de `carregarAtor`, porque ele também resolve o autor que perdeu o vínculo |

## Aprovação
- [x] **Aprovada por:** Sciuba (dono do produto) em 2026-12-08 — implementação liberada (spec #270 e schema, no [comentário da #71](https://github.com/itConesul/CRMPI/issues/71#issuecomment-7521973139)). Implementada em #294, #295 e #296.
