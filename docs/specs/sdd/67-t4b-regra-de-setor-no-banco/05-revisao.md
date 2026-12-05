# 05 — Revisão e aprovação

## Perguntas ao dono
Respondidas em 2026-12-04: o dono (Sciuba) aceitou as sete recomendações.

| # | Pergunta | Decisão (recomendação aceita) |
|---|---|---|
| Q-1 | As tabelas do F6 passam a herdar a conversa **na atualização**, mesmo com o interruptor desligado? Nesse caso o `visibility_mode` de hoje já se aplica a elas e à escrita de mensagem: um `agent` em `own_and_unassigned` deixa de ver, por exemplo, caso de conversa de outro atendente | **Sim.** É o desenho do F6 ("não depende de setor") e o RF-14. Declarar no changelog. A alternativa (nada muda até ligar) exige o interruptor dentro de cada policy |
| Q-2 | Linha sem conversa em compromisso, follow-up, checkpoint, execução de agente e proposta de contato: quem vê? | Compromisso e follow-up criados à mão: **como hoje** (igual à Q-5 da T3.6). Checkpoint, execução e proposta sem conversa: **só `manager`+** |
| Q-3 | (P-C) Demanda ligada a várias conversas: vê quem enxerga **alguma** ou **todas**? | **Todas**: a demanda tem texto que pode vir de qualquer delas. Demanda sem conversa: como hoje |
| Q-4 | (P-B) Trecho de acervo vindo de conversa: quem vê? | **Só `manager`+** para os de origem "conversas"; os demais como hoje |
| Q-5 | (P-E) `crm_lead_reactivations`: regra de lead ou de conversa? | **De lead** |
| Q-6 | Nota e estado de um contato com vários leads: qual lead rege? | Vê quem enxerga **algum** lead do contato; contato sem lead, como hoje |
| Q-7 | (P-D) Tirar da sessão a leitura de `job_queue`, trocando antes a rota de agendamento para o client admin? | **Sim** |

## Já decidido (não reabrir)
Q5, Q10, N2, decisões B, C e D, F6 (2026-11-27), Pergunta 5 (2026-11-30 e 2026-12-02), T3.3b Q-1 a Q-4, requisito de
`fn_conversation_assign` (2026-12-02), T3.5 Q-2 e Q-4. P-A (push) foi resolvida nos #189 a #199.

## Pendente de aprovação
**Regra B no banco (RF-12, `02-design.md` §3.1).** Em 2026-12-05 o dono (Sciuba) pediu o ajuste. O SQL ainda **não foi
aprovado**: nenhuma migration antes da aprovação registrada na #67.

## Aprovação
| Data | Quem | Decisão |
|---|---|---|
| 2026-12-04 | Sciuba | Q-1 a Q-7 aceitas como recomendadas. A spec ainda não estava aprovada |
| 2026-12-04 | Sciuba | **Spec e proposta de schema aprovadas**, com o CA-7, sobre o schema [postado na #67](https://github.com/itConesul/CRMPI/issues/67#issuecomment-7416353860). [Registro na #67](https://github.com/itConesul/CRMPI/issues/67#issuecomment-7419632471) |
| 2026-12-05 | Sciuba | `fn_google_resolve` (achada na T0) entra na migration das tabelas e passa a conferir a conversa; sem conversa, como hoje. [Registro na #67](https://github.com/itConesul/CRMPI/issues/67#issuecomment-7441709078) |
| 2026-12-05 | Sciuba | PR 2: funções `fn_demanda_visivel` e `fn_pode_ver_lead_do_contato` aprovadas, e a regra da linha do tempo só na leitura. [Registro na #67](https://github.com/itConesul/CRMPI/issues/67#issuecomment-7444907572) |
| 2026-12-05 | Sciuba | Revisão dos desvios do PR 2: `demanda_conversas` segue a conversa em vez de ser revogada; avisos, atividade e checkpoint não restringem a inserção; a retomada grava a conversa. [Registro na #67](https://github.com/itConesul/CRMPI/issues/67#issuecomment-7445575033) |
