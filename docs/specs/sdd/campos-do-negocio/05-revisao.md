# 05 — Revisão e aprovação

## Decisões
| Data | Pergunta / mudança | Decisão | Quem |
|---|---|---|---|
| 2026-12-13 | D1 a D8 | **Aprovadas** — as recomendações de `01-requisitos.md`, inclusive a D3 (`origin` e `origin_url` à parte, sem reaproveitar `source`) | Sciuba (dono do produto) |
| 2026-12-13 (rodada 2) | **Recomendações do dono para D1 a D6, trazidas para confirmação:** D1 colunas; D2 `referred_by_contact_id` (FK) + `referred_by_text`, valendo a FK quando houver; **D3 `source` + `source_url`, depois de medir o vocabulário de `source`**; D4 aberto, opções em Configurações, sem CHECK, constante compartilhada; D5 campo próprio; D6 booleano nullable | D1, D2, D4, D5 e D6 **coincidem** com o que já estava aprovado (D2 e D5 ganharam a frase do dono em `01-requisitos.md`). **D3 diverge** da decisão anterior (`origin`) e a medição pede escolha: ver `01-requisitos.md` D3, opções (A) dono / (B) minha | **Resolvida na rodada 2 (abaixo)** |
| 2026-12-13 (rodada 2) | **D3 decidida: opção (B)** — `origin` + `origin_url` à parte, sem reaproveitar `source`. Vale o que já estava aprovado | Sciuba (dono do produto) |
| 2026-12-13 (rodada 2) | D5: `person_type` NÃO decide o tipo do pagador do ganho | Registrado em `01-requisitos.md` D5 | Sciuba |

## Comentários de review
| Data | Revisor | Comentário | Resolução |
|---|---|---|---|

## Aprovação
- [x] **D3 resolvida em 2026-12-13 (rodada 2): opção (B).** A aprovação de D1 a D8 vale por inteiro; a implementação desta frente pode começar depois do merge deste PR
