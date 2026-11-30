# 01 — Requisitos

## Problema
A decisão F6-2 do dono (2026-11-27, [#67](https://github.com/itConesul/CRMPI/issues/67#issuecomment-7219537234)) é: **(a) gravar o
`conversation_id` na atividade** (e não o departamento, para a visibilidade acompanhar a transferência), com backfill;
atividade de tipo conversacional sem origem identificável fica **só para `manager`+**; atividade que não vem de conversa
segue a regra de lead de hoje.

Hoje `crm_lead_activities` tem `lead_id`, `contact_id`, `source_module`, `source_id` e `payload`, e **nenhuma coluna de
conversa** (`supabase/baseline.sql:1405-1418`). Sua policy de leitura olha só o lead (`crm_lead_activities_select`,
`baseline.sql:6366`). Então, mesmo com a RLS de setor ligada na T4b, quem é dono do lead lê a atividade da conversa de outro
setor. Medido em `a28f695` (por leitura, ver `02-design.md` §1):

| Tipo conversacional | Emissor | Onde a conversa está hoje |
|---|---|---|
| `handoff_triggered` | `lib/agent-engine/agent/human-handoff.ts:205` | `source_id` **e** `payload.conversation_id` |
| `handoff_triggered` | `lib/ai/handoff/orchestrator.ts:199` (insert direto, client admin) | só `payload.conversation_id`; **sem `source_id`** |
| `handoff_resolved` | `lib/escalacao/retomada.ts:319` | `source_id` **e** `payload.conversation_id` |
| `conversation_claimed`, `_transferred`, `_released`, `_ai_paused` | `lib/inbox/atividade-de-comando.ts:134` (4 rotas) | `source_id` **e** `payload.conversation_id` |
| **`ai_turn`** | `lib/agent-engine/agent/inbound-turn.ts:3722` | **`source_id` é o id do JOB**; o `payload` **não** tem a conversa |
| **`followup_scheduled`, caminho da IA** (Q-3) | `lib/agent-engine/agent/schedule-followup.ts:172` | **Em lugar nenhum**: `sourceId: null`, o `payload` só tem `retorno_id`, `quando` e `prometido_para`, e `reason` leva o **texto livre da IA**. Histórico sem origem fica `null` |
| `followup_scheduled`, **caminho do CRM** (**não** é conversacional) | `lib/followup/retorno-crm.ts:392` (`agendaRetornoNoCrm`, usado pelas ferramentas MCP), via `registraAtividade` (`:300-309`) | Parte de lead ou contato, **sem conversa**: `sourceId: input.alvo.leadId`. **Segue a regra do lead.** Decisão do dono (revisão do #158, 2026-11-30) |

## Requisitos
Cada requisito aponta para a decisão que o originou.

| ID | Requisito | Origem |
|---|---|---|
| RF-1 | `crm_lead_activities.conversation_id uuid` **nulável**, com **FK composta** `(conversation_id, organization_id)` para `conversations (id, organization_id)` e `on delete set null (conversation_id)`, e índice parcial | F6-2 (a); Q-1 e Q-2 (decisões do dono, 2026-11-30) |
| RF-2 | Os **oito** tipos conversacionais (`ai_turn`, `handoff_triggered`, `handoff_resolved`, `conversation_claimed`, `conversation_transferred`, `conversation_released`, `conversation_ai_paused` **e `followup_scheduled`, só no caminho da IA**) passam a **gravar** a conversa em toda linha nova, nos seis emissores. `followup_scheduled` pelo **CRM** (`retorno-crm.ts`) **não** grava conversa: não há (RF-10) | F6-2 (a); Q-3 (decisão do dono, 2026-11-30) |
| RF-3 | **Backfill** do histórico pela tabela de origens acima: `source_id` (módulos que o apontam), `payload.conversation_id`, e `job_queue` para o `ai_turn`. Só vale se a conversa **existe e é da mesma organização** da atividade | F6-2: "com backfill" |
| RF-4 | O que o backfill não resolve fica **`null`** (nunca um palpite). A regra do dono o dá só a `manager`+, e isso **é aplicado pela T4b**, não aqui | F6-2: "origem não identificável fica só para `manager`+" |
| RF-5 | A atividade de tipo **não** conversacional **não é tocada** pelo backfill nem passa a exigir conversa | F6-2: "segue a regra de lead de hoje" |
| RF-6 | O vocabulário conversacional é **uma constante compartilhada** (`ATIVIDADES_DE_CONVERSA`), usada pelos emissores, pelo backfill (conferido por invariante) e, depois, pela T4b. **Nenhum `CHECK`** em `type` nem exigindo a conversa | `CLAUDE.md` (coluna de vocabulário **aberto**: o `update.sh` do clone com tipo legado quebraria) |
| RF-7 | **Emissor novo não pode esquecer a conversa:** os **sete** tipos conversacionais sem `conversationId` **não compilam**, e se chegarem sem ele em tempo de execução viram **aviso estruturado**, sem derrubar a operação. **`followup_scheduled` fica fora deste gate**: o tipo tem dois caminhos, e o do CRM não tem conversa por natureza. O caminho da IA é protegido por **teste próprio** (CA-3, CA-9) | anti-morte; a timeline é fire-and-forget; revisão do #158 |
| RF-8 | A coluna não pode apontar para conversa de **outra organização**, **garantido pela FK composta**, sem gatilho | multi-tenancy (`CLAUDE.md`); Q-1 |
| RF-9 | **Idempotente e auto-curativa** no baseline: re-aplicar não duplica efeito nem quebra num clone com dado legado | doutrina de migrations |
| RF-10 | **`followup_scheduled` tem duas regras, e o que as separa é o `source_id`**, também no histórico: **`null`** no caminho da IA (`schedule-followup.ts`, conversa gravada nas linhas novas, **segue a regra da conversa**) e **o id do lead** no caminho do CRM (`retorno-crm.ts:307`, **segue a regra do lead**). Esta tarefa **não** grava conversa no caminho do CRM e **mantém** essa distinção observável; **a T4b não pode decidir só pelo `type`** | decisão do dono (revisão do #158, 2026-11-30) |
| RNF-1 | Sem mudança de **RLS, grants, policy, função, gatilho, payload, rota ou tela**. O `payload.conversation_id` **permanece** (leitores antigos seguem funcionando) | escopo: "esta tarefa só grava" |
| RNF-2 | O backfill escala com o histórico: **uma** instrução por origem, sem laço por linha | tabela cresce com o uso |

## Critérios de aceite
A prova de cada um está em [`03-testes.md`](03-testes.md).

| ID | Critério | Cobre |
|---|---|---|
| CA-1 | Num banco com atividades dos 8 tipos nas 5 situações de origem, depois do backfill cada linha tem a conversa certa, **ou `null`** onde não há origem; atividade de tipo não conversacional continua `null` | RF-3, RF-4, RF-5 |
| CA-2 | Re-aplicar a migration e o apêndice do baseline (install e update) não muda nenhuma linha já preenchida e não falha | RF-9 |
| CA-3 | Cada um dos seis emissores grava a conversa na linha nova | RF-2 |
| CA-4 | Emitir um dos **sete** tipos conversacionais sem `conversationId` **não compila**; forçado, loga o aviso e **ainda grava** a linha. `followup_scheduled` **não** entra neste critério (RF-7) | RF-7 |
| CA-5 | Atividade que cita conversa de **outra organização** é recusada pelo banco (insert e update, `foreign_key_violation` `23503`) e **ignorada** pelo backfill. E quem grava uma atividade da **própria conversa** que **não vê** (o `agent` que acabou de transferir, em `own` ou `own_and_unassigned`) **consegue**: o insert passa, com sessão real. **Este segundo caso fica como teste de regressão**: é o defeito que o revisor mediu na versão com gatilho | RF-8 |
| CA-6 | Apagar a conversa **não apaga** a atividade: a linha fica com `conversation_id = null` | RF-1 |
| CA-7 | A lista de tipos do backfill (SQL) e `ATIVIDADES_DE_CONVERSA` (TypeScript) são a **mesma** | RF-6 |
| CA-8 | Nenhuma policy, função, gatilho, grant, rota ou tela muda (RNF-1) | RNF-1 |
| CA-9 | `followup_scheduled` do caminho da **IA** grava `source_id` **nulo** e a **conversa**; o do **CRM** grava `source_id` = **id do lead** e **nenhuma** conversa. Os dois são distinguíveis pela linha, inclusive a que já existe no histórico | RF-10 |

## Fora de escopo
- **A regra que lê a coluna** (RLS da T4b), a **composição lead E conversa** (Pergunta 5, **respondida**: Q-4, a atividade
  conversacional exige a visibilidade do lead **e** da conversa) e o interruptor de setor. Aqui só se grava.
- **As outras tabelas sem `conversation_id`** (`agent_inbox_items`, `lead_notes`, `demandas`…): é a **T3.3b**, uma por PR, e
  depende das perguntas P-B a P-E da T3.2.
- **Tipos fora dos oito** (`send_vetoed`, `promise_unowned`, `note`): ficam fora (Q-3). **`next_action_approved` e `dismissed`**
  gravam o texto da proposta, mas a proposta é por contato e **não tem conversa**: **pendência conhecida**, registrada e não
  resolvida aqui. **`followup_cancelled`** (`retorno-crm.ts:438`) também grava um **motivo em texto livre**; **ninguém mediu
  quem o escreve**, e fica como **pendência conhecida**, junto de `next_action_*`. Os demais tipos de `ActivityType` ninguém
  leu; a T0 desta spec **mede** o que cada um grava.
- **Remover** `payload.conversation_id` ou `source_id` duplicados (DIRC): outro problema, outra migration.
- **A proporção real de linhas sem origem**: exige uma instalação real e **não foi medida** (T3.2 (iv)); esta spec não a promete.

## Perguntas em aberto
As perguntas Q-1 a Q-7 estão em [`05-revisao.md`](05-revisao.md) e **foram decididas pelo dono em 2026-11-30**; a decisão e o
efeito de cada uma estão na tabela "Decisões" de lá. Esta spec está **ajustada a elas**.
