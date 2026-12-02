# 02 — Design

## 1. O que foi medido (leitura, em `e823be3`; **não executei consulta em banco com dados**)

### 1.1 Quem escreve em `agent_inbox_items` e se a conversa está no escopo
Fonte do vocabulário de kinds: `add constraint agent_inbox_items_kind_check` no `baseline.sql`; fonte do que cada kind
aponta: `POLITICAS_DE_AVISO` em `lib/ai/inbox-destino.ts` (hoje o **único** mapa kind → refs aceitos).

| Kind | `refs` (`inbox-destino.ts`) | Emissor (arquivo:linha) | `ref_kind` gravado | Conversa no escopo? |
|---|---|---|---|---|
| `routing_unassigned` | `conversation` | função SQL do roteamento (`baseline.sql:22390`) | `conversation` | **sim**, é o `ref_id` |
| `capabilities_missing` | `conversation` | `agent/inbound-turn.ts:1394` | `conversation` | **sim** (`conversationId`) |
| `message_send_stuck` | `conversation` | `cron/recover-stuck-messages/route.ts:179`; `automation/desfecho-do-envio.ts:201` | `conversation` (o do `desfecho` é **nulo** quando não há conversa) | **sim**, às vezes nula |
| `snooze_expired` | `conversation` | `cron/snooze-watcher/route.ts:96` | `conversation` | **sim** (`c.id`) |
| `promise_unfulfilled` | `conversation` | `agent/inbound-turn.ts:3680`; `agent/operator-turn.ts:691` | `conversation` | **sim** |
| `handoff` (urgência represada) | `contact`, `conversation` | `agent/inbound-turn.ts:3875` | `conversation` | **sim** |
| **`handoff`** (os dois outros) | idem | `agent/human-handoff.ts:175`; `ai/handoff/orchestrator.ts:327` | **`contact`** | **provável** (`human-handoff.ts` diz que a conversa vem da *row* do job; `orchestrator.ts` grava `payload.conversation_id` na atividade do mesmo fluxo): **confirmar na T0** |
| `job_dead` | `conversation`, `job_queue`, `cron_jobs` | `queue/queue.ts:317,416` (SQL); `cron/scheduler.ts:179` | `cron_jobs` no scheduler; **a medir** nos dois de `queue.ts` | **a medir (T0)** |
| `appointment_outcome_required`, `appointment_recovery_review`, `other` com `ref_kind='appointment'` | `appointment` | 6 funções SQL do baseline (`20233`, `20304`, `21388`, `22822`, `22845`, `22883`) | `appointment` | **não** diretamente (ver Q-2) |
| Os demais (`qr_rescan`, `budget_*`, `event_dead`, `followup_dead`, `risk_backlog_seeded`, `reactivation_expired`, `contact_proposal_expired`, `midia_nao_lida`, `conhecimento_nao_indexado`, `channel_*`, `promotion_review`, `judge_unaligned`, `next_action_ambiguous`, `other` de canal/IA/LGPD) | sem `conversation` | vários | `organization`, `ai_budget`, `channel_session`, `followup_enrollment`, `contact`, `ai_knowledge_source`… | **não**: aviso **da organização** ou de contato |

**O que isto decide:**
1. **Cinco kinds são sempre de conversa** e entram no gate de compilação: `routing_unassigned`, `capabilities_missing`,
   `message_send_stuck`, `snooze_expired`, `promise_unfulfilled`. (`message_send_stuck` pode chegar sem conversa quando
   a mensagem não a tinha; nesse caso grava `null` e o aviso **avisa em log**, ver §2.2.)
2. **Dois kinds são mistos** e **não** entram no gate: `handoff` e `job_dead`. O que os separa é o `ref_kind`/o escopo
   do emissor (mesmo defeito que a T3.3 achou em `followup_scheduled`). Protegidos por teste próprio (CA-3, CA-9).
3. **`handoff` com `ref_kind='contact'` não é resolvível pelo backfill** (RF-4): um contato com conversas em dois
   setores tornaria a escolha um palpite. Linhas novas passam a gravar a conversa **sem trocar o `ref_kind`** (o dedupe,
   `human-handoff.ts:179` e o `orchestrator.ts:310`, é por contato e **não muda**).

### 1.2 Quem lê
- **Sessão (RLS):** `hooks/notifications/useCentralAlerts.ts` (Realtime; tabela na publicação, `baseline.sql:23529`).
  **É aqui que a regra da T4b atua.**
- **Client admin com filtro só de organização:** `app/api/v1/ai/inbox` (`route.ts`, `[id]/route.ts`, `resolve-all/route.ts`),
  `app/api/v1/ai/budget/route.ts`, `lib/lgpd/export-collector.ts:732` e outros. São da **T3.5** (e a varredura de AST da
  T3.4 já os conta na dívida). **Esta tarefa não os toca.**
- **Policy de insert:** `agent_inbox_items_insert_agent` (`baseline.sql:24420`) é *restrictive* e só admite
  `kind='next_action_ambiguous'` por sessão: **não** é kind de conversa, então não muda.

## 2. Desenho
### 2.1 Banco (migration `0250`, **o próximo número livre na hora**: `ls supabase/migrations`; a `0249` é do #198, ainda aberto, e a última mergeada é a `0248`, do #193)
Ordem **load-bearing**, igual à 0245:
1. `alter table public.agent_inbox_items add column if not exists conversation_id uuid;`
2. FK composta, em bloco `do` idempotente, `NOT VALID` + `VALIDATE`, **`on delete set null (conversation_id)`** (PG15+)
   para `conversations (id, organization_id)`. O índice único `(id, organization_id)` **já existe** (0245); a tarefa
   **confere** que existe antes de criar a FK e **não** o recria.
3. Índice parcial `(organization_id, conversation_id) where conversation_id is not null`.
4. **Um `UPDATE`** (RNF-2): `set conversation_id = i.ref_id from conversations c where i.ref_kind = 'conversation' and
   i.conversation_id is null and c.id = i.ref_id and c.organization_id = i.organization_id`. `ref_id` é `uuid` na tabela,
   então **não há cast que levante erro** em clone com texto legado. Sem palpite: **só** `ref_kind='conversation'`.
- **Sem função, gatilho, grant, policy.** `database.types.ts` regenerado **só no trecho da tabela** (a armadilha de
  regenerar tudo está em `ambiente-dev-windows`).
- **`update.sh`:** coluna nulável, FK `NOT VALID` + `VALIDATE` (linha que viole fica `null` antes: o `UPDATE` só preenche
  conversa que existe e é da mesma organização). Imagem antiga convive com banco novo.

### 2.2 Código
- `AVISOS_DE_CONVERSA` (5 kinds, §1.1) e `conversationId` em `insertInboxItem` (`lib/agent-engine/db/repository.ts:130`),
  tipado como **união discriminada**: kind de `AVISOS_DE_CONVERSA` ⇒ `conversationId` obrigatório (`string | null`
  explícito, nunca omitido); os demais ⇒ opcional. **`null` explícito grava e loga** `inbox.aviso_sem_conversa` com o kind.
- Os emissores com **client supabase-js** (`recover-stuck-messages`, `snooze-watcher`, `desfecho-do-envio`,
  `orchestrator`) passam por uma função de montagem comum (`montaAvisoDeConversa`) para o gate valer nos dois estilos.
  Quem hoje grava `ref_kind:'conversation'` passa `conversation_id: <o mesmo id>`.
- **A função SQL `routing_unassigned`** (`baseline.sql:22390`) é o único emissor de kind de conversa **em SQL**. Gravar
  a coluna ali exige `create or replace function`, que o RNF-1 proíbe. **Decisão:** esta tarefa **não** recria a função
  e o backfill cobre o histórico; as linhas **novas** de `routing_unassigned` ficam sem a coluna até a tarefa T6, que
  recria **só essa função** (`create or replace`, revogando `PUBLIC`/`anon` de novo, como a doutrina pede). Ver Q-3.

### 2.3 O que NÃO muda
`ref_kind`/`ref_id`, o `CHECK` de `kind`, o dedupe, o resolvedor de destino, as rotas, o Realtime, as policies.

## 3. `demandas` (decisão desta spec: **nenhuma coluna**)
`demandas` já se liga a conversas por `demanda_conversas (organization_id, demanda_id, conversation_id)`, FK real com
`on delete cascade`, **n:n** (`baseline.sql:10342`). Uma coluna `conversation_id` em `demandas` **duplicaria** o vínculo
e **não caberia** numa demanda de várias conversas (anti-pattern 2 do `CLAUDE.md`: duplicação sem fonte de verdade).
O que falta é a **P-C** (`05-revisao.md` da spec-mãe): quem vê a demanda, quem vê **alguma** conversa vinculada ou só
quem vê **todas**? É decisão do dono, e é **da T4b** (escreve a policy). Esta spec **não a toma**. Quando a P-C for
respondida, a T4b usa `demanda_conversas`; **não há PR de schema da T3.3b para `demandas`**.

## 4. `lead_notes` (decisão (a) de Cauan, 2026-12-02: **nenhuma coluna; segue a regra de lead**)
`lead_notes` é a **memória durável do contato** (`contact_id`, sem conversa; `lib/agent-engine/agent/lead-notes.ts:195`).
Uma nota nova pode **consolidar** notas antigas (`supersedes`) que vieram de conversas diferentes: um único
`conversation_id` não descreve a nota, e gravá-lo apagaria a propriedade que a faz útil. A decisão é a mesma que a P-E
propõe para `lead_state`: **a nota segue a visibilidade do lead, não a da conversa**.
- **Esta spec não grava nada em `lead_notes`.** O que ela faz é registrar a decisão e **uma lacuna que a T4b resolve**:
  `lead_notes` tem `contact_id`, não `lead_id`, e `fn_can_view_lead` recebe o **dono de um lead**. Um contato pode ter
  vários leads. Qual lead rege a nota (qualquer um que o usuário veja? o mais recente?) **não está nos registros** e
  **fica como pergunta à T4b** (Q-4), não como invenção aqui.
- Leitores: `contacts/[id]/crm-summary` (sessão, tela) e o agente (service role). Nenhum muda.

## 5. Living System Checklist (`docs/doctrine/sistema-vivo.md`)
| Pergunta | Resposta |
|---|---|
| Tem entrada e saída? | Entrada: os ~10 emissores da §1.1. Saída: **a policy da T4b** (consumidor declarado, **ainda não existe**) e o resolvedor de destino (`inbox-destino.ts`), que segue usando `ref_*` |
| Emite atividade/log? | O aviso estruturado `inbox.aviso_sem_conversa` (§2.2) |
| Aparece na tela? | Não muda tela. A coluna é lida só pela T4b |
| Tem porta na navegação? | Não aplicável (nenhuma tela nova) |
| Anti-morte? | O gate de compilação + o aviso em tempo de execução (RF-7); o invariante de CA-7 reprova kind novo de conversa fora da lista |
| **Laço de retorno (invariante 7)** | **Se esta tarefa errar** (grava a conversa errada, ou deixa `null` o que tinha), **a T4b esconde o aviso de quem devia vê-lo ou o mostra a quem não devia.** O sinal é o invariante `aviso-diz-a-conversa` (banco) e o aviso em log; o que muda no sistema é o aviso `null` de um kind de conversa ir para `manager`+ |
| Mapa vivo | Aresta `agent_inbox_items → conversations` e consumidor declarado (T4b), em `docs/architecture/` (T7) |

## 6. Perguntas (**Q-1 a Q-4 respondidas pelo dono em 2026-12-02**, todas aceitas como propostas: ver `05-revisao.md`)
| ID | Pergunta | Recomendação |
|---|---|---|
| Q-1 | `handoff` com `ref_kind='contact'` e linhas antigas: aceita que o histórico fique `null` (⇒ `manager`+ quando a T4b chegar) em vez de resolver pelo contato? | **Sim.** Resolver pelo contato é palpite. As linhas **novas** gravam a conversa (CA-9) |
| Q-2 | Os avisos `appointment_*` e `other` de compromisso **não** entram em `AVISOS_DE_CONVERSA` e **não** são backfilled pela conversa do compromisso (`calendar_appointments.conversation_id`, que existe). Seguem a regra que `calendar_appointments` ganhar na T4b. Aceita? | **Sim.** Resolver pelo compromisso mistura duas tabelas num PR de "só grava"; a T4b faz um `join` único se quiser |
| Q-3 | Recriar a função SQL de `routing_unassigned` na **T6** desta spec (linhas novas gravam a coluna), ou deixar para a T4b? | **Na T6**, em commit próprio: sem isso, a conversa sem responsável (o aviso que mais se repete) ficaria `null` para sempre e iria a `manager`+ |
| Q-4 | `lead_notes`: qual lead rege uma nota de contato com vários leads? | **Não tomo.** Vai à T4b com a P-E; é decisão de desenho dentro da regra de lead que o dono já escolheu |
