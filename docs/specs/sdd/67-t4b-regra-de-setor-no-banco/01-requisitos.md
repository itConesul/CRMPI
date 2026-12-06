# 01 — Requisitos

Escopo congelado (dono, 2026-12-01): só o que o PRD-01 e as decisões registradas na #67 pedem.

| ID | Requisito | Origem |
|---|---|---|
| RF-1 | `agent` vê só a conversa sem setor ou de um dos seus; o dono vê sempre; `manager`, `admin` e platform admin veem tudo | RF-7, RF-8, Q5 |
| RF-2 | `viewer` vê a conversa sem setor ou de um dos seus setores | RF-16, Q10 |
| RF-3 | O setor soma com o `visibility_mode`; nenhum substitui o outro | `02-design.md` §2.2 da #67 |
| RF-4 | Tudo depende do interruptor `settings.department_isolation.enabled`: desligado, a função não olha setor | RF-18; F6 |
| RF-5 | `insert`, `update` e `delete` em `conversations` e `messages` exigem papel mínimo e conversa visível | RF-14, N2 |
| RF-6 | `agent` não muda nem zera o `department_id` | decisão de 2026-11-17 |
| RF-7 | As tabelas com conteúdo de conversa seguem a visibilidade da conversa, na leitura e na escrita | F6-1 |
| RF-8 | Atividade conversacional exige visibilidade do lead **e** da conversa; sem origem, só `manager`+ | F6-2; Pergunta 5 |
| RF-9 | `fn_conversation_assign` chamada com sessão de usuário exige que ele enxergue a conversa | dono, 2026-12-02 |
| RF-10 | As rotas com client admin que a RLS não alcança aplicam a mesma regra: `ai/inbox` (GET), `ai/inbox/[id]`, `ai/inbox/resolve-all`, `demandas/[id]` | T3.5, Q-2 e Q-4 |
| RF-11 | Nenhum chamador fica na assinatura antiga da função | condição 2 da aprovação |
| RF-12 | Regra B também no banco: com sessão de usuário, abaixo de `manager`, não se atribui conversa com setor a quem é de fora dele; os casos de borda são os da RF-15 da #67 | RF-15 da #67 ("a trava no banco é decisão da T4b") |
| RNF-1 | `update.sh` em clone com dados: idempotente, sem travar tabela com tráfego | doutrina; §4.4 |
| RNF-2 | Índice em `conversation_id` e `explain` com volume para cada policy nova | F6; condição 6 |

## Critérios de aceite
| ID | Critério | Cobre |
|---|---|---|
| CA-1 | Operador de Suporte não vê conversa de Comercial (verbatim da #67) | RF-1 a RF-4 |
| CA-2 | Nem recebe os eventos Realtime dela | RF-1, RF-7 |
| CA-3 | A escrita fora do alcance não altera nenhuma linha | RF-5, RF-6, RF-9 |
| CA-4 | Cada tabela do F6 respeita a conversa | RF-7, RF-8 |
| CA-5 | Com o interruptor desligado, `conversations` e `messages` são lidas como hoje | RF-4 |
| CA-6 | Install e update do baseline passam; nada referencia a assinatura antiga | RF-11, RNF-1 |
| CA-7 | Em `ai/inbox` (GET), a lista cortada por `limit` e o `open_count` contam só o que quem chama enxerga; filtrar depois da consulta reprova o mesmo teste | RF-10; RF-3 e CA-4 da T3.4 |
| CA-8 | O banco recusa a atribuição para fora do setor, pela função e por escrita direta, e decide como `decidirTransferenciaEntreSetores` | RF-12 |

## Fora de escopo
- Isolamento no MCP (T3.6) e tela do interruptor com aviso (T6b).
- Número de WhatsApp por departamento (#135), distribuição por setor (#68, #73).
- Leads e contatos por setor além de RF-8 (#80).
- A perda de `conversation_id` na união do nono dígito em `calendar_appointments`, `lead_checkpoints` e
  `ai_reply_drafts` (anterior a esta tarefa; ver riscos). (acréscimo da spec)
