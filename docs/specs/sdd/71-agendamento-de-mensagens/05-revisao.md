# 05 — Revisão e aprovação

## Decisões
| Data | Pergunta / mudança | Decisão | Quem |
|---|---|---|---|
| 2026-12-07 | Q-1: o cliente escreve antes do horário | Cancelar e avisar | cMoreiraSul (a confirmar pelo dono do produto) |
| 2026-12-07 | Q-2: canal oficial, depois do fim da janela | Recusar o agendamento | cMoreiraSul (a confirmar pelo dono do produto) |
| 2026-12-07 | Q-3: horário fora da janela do número | Recusar e sugerir a próxima abertura | cMoreiraSul (a confirmar pelo dono do produto) |
| 2026-12-07 | Q-4: autor saiu ou virou `viewer` | Não enviar e avisar | cMoreiraSul (a confirmar pelo dono do produto) |
| 2026-12-07 | Q-4, completada após o review: o autor deixa de ver a conversa | Não enviar e avisar | cMoreiraSul |

## Aprovação do schema (#71)
- [ ] **Aprovado por:** ______ em ______ — link do comentário na issue

## Comentários de review
| Data | Revisor | Comentário | Resolução |
|---|---|---|---|
| 2026-12-07 | Sciuba | O disparador usa cliente admin: exigir que o autor ainda veja a conversa, com critério para a transferida, e unidades no CA-22 | Atendido (RF-14, CA-22, CA-35). Uso `carregarAtores` no lugar de `carregarAtor`, porque ele também resolve o autor que perdeu o vínculo |

## Aprovação
- [ ] **Aprovada por:** ______ em ______ — implementação liberada
