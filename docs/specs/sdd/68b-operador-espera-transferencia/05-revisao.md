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
| 2026-12-17 | Espera (DT-03) | O selo de cor conta só o expediente e mostra ao lado o tempo corrido. Vale o expediente **da organização** até existir o do departamento (nota da DT-03, 2026-12-16). RF-06/RF-07, CA-06 e CA-08 ajustados | Comentário "DECISÃO DO DONO · 2026-12-17 · spec 68b" no PR #311 |
| 2026-12-17 | Transferir para setor | O gerente escolhe entre os departamentos das unidades a que tem acesso; o administrador vê todas; o diálogo avisa quando a conversa sai da vista de quem transfere (RF-12, RF-17) | idem |
| 2026-12-17 | Nota obrigatória | Vale para toda transferência, por colega ou por setor. **Altera a DT-02**, que dizia "opcional dentro do mesmo departamento". RF-11, RF-12, CA-10, CA-16, CA-18 | idem |
| 2026-12-17 | Interruptores | `department_isolation` e `unit_access` ligados no piloto; a opção de setor exige o isolamento ligado (RF-13) | idem |

## Comentários de review
| Data | Revisor | Comentário | Resolução |
|---|---|---|---|
| 2026-12-17 | revisão automática (`itConesul`, 14:58) | A nota obrigatória quebra chamadores da rota `/transfer`, e a API é versionada: listar chamadores (tela, MCP, automações, handoff), definir o comportamento para token e declarar o impacto em `.changes/` | Resolvido: lista medida em `01-requisitos.md` (Riscos); 422 sem `reason` por sessão e token (CA-21); T3 `exige_acao` (`02-design.md` §3). Fica a **Q-7** (ferramenta MCP), pendente do dono |
| 2026-12-17 | revisão automática (`itConesul`) | A spec precede as decisões transversais e conflita com a DT-02 (RF-12, CA-16), a DT-03 (espera só no expediente) e a DT-01 (RF-12 sem os departamentos que o gerente escolhe); RF-13 sem o interruptor; `status` e checklist do README incoerentes | Resolvido nesta revisão: RF-07, RF-11 a RF-14, RF-17, CA-06, CA-08, CA-10, CA-15, CA-16, CA-18 a CA-20, README. Fica a **Q-6** (`unit_access` desligado) |

## Aprovação
A aprovação de 2026-12-13 vale para o texto anterior. As decisões de 2026-12-17 mudam requisitos e critérios, e a
liberação da implementação volta a ser do dono: o estado é `em-revisao` até ele reaprovar.

- [x] Aprovada por: Sciuba (dono do produto) em 2026-12-13, sobre o texto anterior às decisões de 2026-12-17
- [ ] **Reaprovada por:** dono do produto, sobre o texto de 2026-12-17 — implementação liberada
