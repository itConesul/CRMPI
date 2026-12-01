# 05 — Revisão e aprovação

## Decisões
| Data | Pergunta | Decisão | Quem |
|---|---|---|---|
| 2026-12-01 | 1. O que zera, em conversa com titular, pelo CRM? | Só a resposta do titular | Sciuba (no chat) |
| 2026-12-01 | 2. Resposta digitada no celular? | Continua zerando | Sciuba (no chat) |
| 2026-12-01 | 3. Conversa sem titular? | Continua zerando | Sciuba (no chat) |
| 2026-12-01 | Ordem do processo | Implementar junto; código em rascunho até a spec ser aprovada | Sciuba (no chat: "ja implementa") |

**Interpretação confirmada no review:** resposta de IA aprovada conta como resposta de quem aprovou (CA-5).

## Comentários de review
| Data | Revisor | Comentário | Resolução |
|---|---|---|---|
| 2026-12-01 | cMoreiraSul (#177) | Depois da #176, o README de arquitetura e a spec da #70 também ficam falsos | Entraram na T5 |
| 2026-12-01 | cMoreiraSul (#178) | Titular lido antes do envio: uma transferência no intervalo deixa o antigo zerar o contador do novo | A escrita do zero passou a filtrar pelo titular |

## Aprovação
- [x] **Aprovada por:** cMoreiraSul, 2026-12-01, em `0bdb0b1` (#177)
