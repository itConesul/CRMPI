# 01 — Requisitos

## Problema
Quando alguém que não é o titular responde uma conversa, o contador de não lidas do titular vai a zero.

## Requisitos
| ID | Requisito | Origem |
|---|---|---|
| RF-1 | Em conversa com titular, pelo CRM só a resposta do próprio titular zera. Outra pessoa, token de API, IA e automação mantêm | Issue, "O que fazer"; decisão 1 |
| RF-2 | Resposta digitada no celular continua zerando (autor desconhecido) | Decisão 2 |
| RF-3 | Conversa sem titular: responder continua zerando | Decisão 3 |
| RF-4 | O contador preservado se mantém depois de atualizar a instalação | Issue, "Aceite" |

## Critérios de aceite
| ID | Critério | Cobre |
|---|---|---|
| CA-1 | Com titular A e contador 3, a resposta de B pelo CRM mantém 3 | RF-1 |
| CA-2 | A resposta do próprio titular zera | RF-1 |
| CA-3 | O valor se mantém depois de reaplicar o baseline | RF-4 |
| CA-4 | (acréscimo da spec) O eco de um envio em andamento não zera; a digitação real no celular zera | RF-1, RF-2 |
| CA-5 | (acréscimo da spec) Resposta de IA aprovada segue o aprovador: zera se for o titular ou se não houver titular | RF-1, RF-3 |

## Fora de escopo
- Mudar quem pode responder uma conversa.
- Saber quem digitou no celular.
- Eco de envio no canal Zernio (não verificado; ver `02-design.md`).
