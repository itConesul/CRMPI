# 05 — Revisão e aprovação

## Decisões
| Data | Pergunta / mudança | Decisão | Quem |
|---|---|---|---|
| 2026-12-07 | Q-1: quem a recusa fora das 24 h alcança? | Caminho B: a W-04 entra nesta spec (pessoa, token de API e automação; a IA mantém a trava própria) | cMoreiraSul |
| 2026-12-07 | Q-2: `{{nome_atendente}}` completo ou primeiro nome? | Completo | cMoreiraSul |
| 2026-12-07 | Q-3: listar modelos para `agent` entra nesta spec? (não estava no plano) | Sim (RF-03) | cMoreiraSul |
| 2026-12-07 | Q-4: variável que não é texto fica de fora? | Não: entra, com um campo por variável | cMoreiraSul |
| 2026-12-07 | Q-5: variável sem valor bloqueia o envio? | Sim (RF-07) | cMoreiraSul |
| 2026-12-07 | Q-1, revista após o review: a IA fica fora da recusa? | Não. A recusa vale para qualquer ator, com tratamento nos caminhos automáticos (substitui a parte "a IA mantém a trava própria") | cMoreiraSul |
| 2026-12-07 | Emenda: o CA-20 pedia `SendToolError` como recusa definitiva, mas o adaptador do motor também o repete | Motor sem mudança; a nova tentativa é barrada pelo `before_send` | cMoreiraSul |
| 2026-12-07 | Emenda: envio já saído reapresentado com a janela fechada | Devolve a mensagem, sem recusar | cMoreiraSul |

## Comentários de review
| Data | Revisor | Comentário | Resolução |
|---|---|---|---|
| 2026-12-07 | Sciuba | `aviso-ao-lead.ts` e `finalize.ts` enviam como `ai_agent` sem conferir a janela: incluir na recusa ou declarar fora | Incluídos (RF-05, RF-06, CA-18, CA-19). O motor entrou junto (CA-20), para não repetir o envio recusado |

## Aprovação
- [x] **Aprovada por:** Sciuba (dono do produto), review `APPROVED` no [PR #269](https://github.com/itConesul/CRMPI/pull/269), que mergeou a spec — implementação liberada. Implementada em #277, #278 e #281.
