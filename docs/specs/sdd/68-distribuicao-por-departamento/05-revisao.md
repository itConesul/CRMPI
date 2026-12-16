# 05 — Revisão e aprovação

## Decisões
| Data | Pergunta / mudança | Decisão | Quem |
|---|---|---|---|
| 2026-12-08 | D1: recorte | Spec A só distribuição por departamento; spec B o restante da #68 | cMoreiraSul |
| 2026-12-08 | D2: ninguém do departamento disponível | A conversa fica na fila e o aviso é aberto; nunca vai para fora | cMoreiraSul (a confirmar pelo dono do produto) |
| 2026-12-08 | D3: `manager`/`admin` que não é membro entra no rodízio | Não | cMoreiraSul (a confirmar pelo dono do produto) |
| 2026-12-08 | Q-1: o repasse da IA atribui em modo manual | Mantém; só passa a respeitar o departamento | cMoreiraSul (a confirmar) |
| 2026-12-08 | Q-2: texto do aviso de conversa sem responsável | Mantém; mudar exige migration | cMoreiraSul |
| 2026-12-08 | Nova medição em `96beac3`: o #272 já filtra pelo departamento do número | A spec passa a tratar o que falta, o departamento da conversa (RF-01, RF-05, RF-06, CA-03, CA-10) | spec |
| 2026-12-08 | Q-3: número e conversa de departamentos diferentes | Vale o da conversa | recomendação da spec, a confirmar no review |

## Comentários de review
| Data | Revisor | Comentário | Resolução |
|---|---|---|---|

## Aprovação
- [ ] **Aprovada por:** ______ em ______ — implementação liberada

## Decisões do dono de 2026-12-16 (decisões transversais)
| Data | Pergunta / mudança | Decisão | Quem |
|---|---|---|---|
| 2026-12-16 | Q-3 | Vale o departamento da conversa (DT-01) | DECISÃO DO DONO · 2026-12-16 · #68 |
| 2026-12-16 | D2 (ninguém disponível) | Fila do departamento + aviso ao **gerente da unidade** (DT-05). Confirma D2 e acrescenta o destinatário; o texto e o destino do aviso ficam pendentes (RF-03, emenda) | DECISÃO DO DONO · 2026-12-16 · #68 |
| 2026-12-16 | Casos negativos | Entram CA-11 a CA-14 (offline no meio, capacidade cheia, fora do expediente, aviso ao gerente) | DECISÃO DO DONO · 2026-12-16 · #68 |
| 2026-12-16 | Expediente | O da organização, até existir o do departamento (nota da DT-03) | DECISÃO DO DONO · 2026-12-16 · DT-03 |
