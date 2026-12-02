# 01 — Requisitos

## Problema
A decisão F6-1 do dono (2026-11-27, [#67](https://github.com/itConesul/CRMPI/issues/67#issuecomment-7219537234)) põe
`agent_inbox_items` entre as tabelas "lidas pelas telas, **sem** `conversation_id`", e o mecanismo do dono para esse tipo é:
**gravar o `conversation_id`, backfill e a mesma RLS; o que não der para ligar fica só para `manager`+**.

Hoje a tabela tem `ref_kind text` e `ref_id uuid` (`supabase/baseline.sql:6453`), sem FK, e a policy de leitura olha só a
organização. Quem lê: `GET /api/v1/ai/inbox` (client **admin**, filtro só por organização: é caso da **T3.5**, não desta) e
o Realtime (`hooks/notifications/useCentralAlerts.ts`, por **sessão**, onde a RLS da T4b atua). A tabela está na publicação
`supabase_realtime` (`baseline.sql:23529`).

A medição por kind (`02-design.md` §1) mostra que a conversa **é conhecida** em parte dos emissores e **não existe** em
outra parte (avisos da organização: orçamento, QR, circuito, worker). Esta tarefa só liga o que tem origem comprovável.

## Requisitos
| ID | Requisito | Origem |
|---|---|---|
| RF-1 | `agent_inbox_items.conversation_id uuid` **nulável**, com **FK composta** `(conversation_id, organization_id)` para `conversations (id, organization_id)`, `on delete set null (conversation_id)`, e índice parcial `(organization_id, conversation_id) where conversation_id is not null`. O índice único `(id, organization_id)` em `conversations` **já existe** (0245) | F6-1; molde da T3.3 (Q-1, Q-2 de lá) |
| RF-2 | Os emissores que **conhecem a conversa** passam a gravá-la em toda linha nova (lista medida em `02-design.md` §1). O **dedupe não muda**: continua pela chave que cada emissor usa hoje (`kind` + `ref_kind`/`ref_id`) | F6-1 |
| RF-3 | **Backfill** só por **uma** origem comprovável: `ref_kind='conversation'` (o `ref_id` **é** a conversa). Só vale se a conversa **existe e é da mesma organização**. `ref_kind='appointment'` **não** é resolvido pelo compromisso (Q-2) | F6-1: "com backfill" |
| RF-4 | O que o backfill não resolve fica **`null`**, **nunca um palpite**. Em particular `ref_kind='contact'` (handoff) **não** é resolvido pelo contato: o contato pode ter conversas em setores diferentes | F6-1: "o que não der para ligar" |
| RF-5 | Aviso **da organização** (sem conversa por natureza) **não é tocado** e segue a regra de hoje. **Quem separa os dois é o `kind` + `ref_kind`, e a T4b não pode decidir só pelo `kind`** (`handoff`, `job_dead` e `other` têm refs mistos) | decisão do dono; molde de RF-10 da T3.3 |
| RF-6 | Os kinds **sempre de conversa** são **uma constante compartilhada** (`AVISOS_DE_CONVERSA`: `routing_unassigned`, `capabilities_missing`, `message_send_stuck`, `snooze_expired`, `promise_unfulfilled`), conferida contra `POLITICAS_DE_AVISO` (`lib/ai/inbox-destino.ts`), e **nenhum `CHECK`** exigindo a conversa. `handoff` e `job_dead` são **mistos** e ficam **fora** da constante | `CLAUDE.md` (coluna de vocabulário aberto); molde de RF-7 da T3.3 |
| RF-7 | **Emissor novo não pode esquecer a conversa:** um kind de `AVISOS_DE_CONVERSA` sem `conversationId` **não compila** em `insertInboxItem`; se chegar `null` em tempo de execução vira **aviso estruturado** e **ainda grava** a linha. Os emissores com client supabase-js usam a mesma função de montagem. `handoff` e `job_dead` são protegidos por **teste próprio** (CA-3, CA-9) | anti-morte; a Central é best-effort |
| RF-8 | A coluna não pode apontar para conversa de **outra organização**, **garantido pela FK composta**, sem gatilho | multi-tenancy; Q-1 da T3.3 |
| RF-9 | **Idempotente e auto-curativa** no baseline | doutrina de migrations |
| RNF-1 | Sem mudança de **RLS, grants, policy, gatilho, rota ou tela**, e sem função **na migration da coluna**. **Única exceção, declarada:** a função SQL que emite `routing_unassigned` é recriada na T6 (Q-3), em migration própria, depois da coluna. `ref_kind`/`ref_id` **permanecem** (o resolvedor de destino, o dedupe e o `resolve-all` dependem deles) | escopo: "esta tarefa só grava" |
| RNF-2 | Backfill com **uma** instrução por origem, sem laço por linha | tabela cresce com o uso |
| RNF-3 | `agent_inbox_items.organization_id` é **nulável** (avisos de plataforma). A FK composta, com `MATCH SIMPLE`, **não é verificada** quando a organização é nula, e essas linhas **nunca** têm conversa | medido em `baseline.sql:6455` |

## Critérios de aceite
A prova de cada um está em [`03-testes.md`](03-testes.md).

| ID | Critério | Cobre |
|---|---|---|
| CA-1 | Num banco com avisos das 5 situações de origem, depois do backfill cada linha tem a conversa certa **ou `null`**; aviso da organização continua `null` | RF-3, RF-4, RF-5 |
| CA-2 | Re-aplicar a migration e o apêndice do baseline (install e update) não muda nenhuma linha já preenchida e não falha | RF-9 |
| CA-3 | Cada emissor da lista de `02-design.md` §1 grava a conversa na linha nova, e o **dedupe segue o mesmo** (um segundo aviso aberto do mesmo episódio continua não criando outra linha) | RF-2 |
| CA-4 | Emitir um kind de `AVISOS_DE_CONVERSA` sem `conversationId` **não compila**; forçado, loga o aviso e **ainda grava** | RF-7 |
| CA-5 | Aviso que cita conversa de **outra organização** é recusado pelo banco (`23503`) e **ignorado** pelo backfill; e um emissor que grava aviso da **própria conversa** sem poder ver essa conversa **consegue** (insert passa, com sessão real) | RF-8 |
| CA-6 | Apagar a conversa **não apaga** o aviso: a linha fica com `conversation_id = null` | RF-1 |
| CA-7 | Todo kind cuja política em `POLITICAS_DE_AVISO` tem **só** `conversation` em `refs` está em `AVISOS_DE_CONVERSA`, e todo kind da constante existe em `POLITICAS_DE_AVISO`; os que misturam `conversation` com outra ref (`handoff`, `job_dead`) estão numa lista de mistos **com justificativa** | RF-6 |
| CA-8 | Nenhuma policy, função, gatilho, grant, rota ou tela muda (RNF-1) | RNF-1 |
| CA-9 | `handoff` emitido com `ref_kind='contact'` (`human-handoff.ts`, `orchestrator.ts`) grava **também** a conversa quando ela está no escopo, e o dedupe **continua pelo contato** | RF-2, RF-4 |

## Fora de escopo
- **A regra que lê a coluna** (RLS da T4b) e o interruptor de setor.
- **`GET /api/v1/ai/inbox`, `resolve-all` e `[id]` com client admin sem filtro de setor:** é a **T3.5** (uma rota por commit).
- **`demandas`** (sem coluna: ver `02-design.md` §3; falta a decisão **P-C** para a T4b) e **`lead_notes`** (sem coluna: §4).
- **Remover** `ref_kind`/`ref_id`, mudar o `CHECK` de `kind` ou criar kind novo.
- **A proporção real de linhas sem origem** numa instalação (NÃO MEDIDO: só em instalação real, como a T3.2 (iv)).
