# 05 — Revisão

## Histórico de decisões
| Data | Quem / onde | O quê | Efeito | Estado |
|---|---|---|---|---|
| 2026-11-27 | Dono, [#67](https://github.com/itConesul/CRMPI/issues/67#issuecomment-7219537234) | **F6-1 (a):** as tabelas "lidas pelas telas, sem `conversation_id`" gravam o `conversation_id`, com backfill e a mesma RLS; o que não der para ligar fica só para `manager`+. Uma tabela por PR | Base desta spec | ✅ decidida |
| 2026-12-01 | Dono (via Sciuba), #67 | A #67 fecha na próxima release com **escopo congelado**; T3.3b é o item 2 do plano e é de Cauan | Esta spec **não propõe feature nova** | ✅ decidida |
| 2026-12-02 | Cauan, ao desenhar a T3.3b — instrução | **`lead_notes` segue a regra de lead, sem coluna** (opção (a)): a nota é do contato e pode consolidar notas de várias conversas | `02-design.md` §4; só a T4b muda | ✅ **confirmada pelo dono em 2026-12-02** (linha abaixo): deixou de ser só instrução |
| 2026-12-02 | Autor | **`demandas` não precisa de coluna** (`demanda_conversas` já liga, n:n). Falta a **P-C** | `02-design.md` §3 | ⏳ **P-C segue do dono**: o comentário de 2026-12-02 abaixo **não** a responde |
| 2026-12-02 | Sciuba, no [review do #194 em `34e6122`](https://github.com/itConesul/CRMPI/pull/194#pullrequestreview-6151692460): **correção do revisor** | A numeração da migration estava velha (`02-design.md` §2.1 dizia que a última era a `0247`, e a `0248` já era do #193). A da T2 é a próxima livre na hora; a da T6 diz só "o próximo livre depois da da T2" | `02-design.md` §2.1 e `04-tarefas.md` (T2, T6) | ✅ feita em `66e429c`; o número seguiu mudando (`2dd07f8`: `0250`, porque a `0249` é do #198, aberto) e **não deve ser fixado de novo** |
| 2026-12-02 | Sciuba, no [#194](https://github.com/itConesul/CRMPI/pull/194#issuecomment-7347230821) — **decisões do dono** | **Q-1:** aceita, o histórico de `handoff` por contato fica `null` e vai só a `manager`+ quando a T4b chegar. **Q-2:** aceita, os avisos `appointment_*` seguem a regra de `calendar_appointments` na T4b. **Q-3:** aceita, a função SQL de `routing_unassigned` é recriada na T6 da própria T3.3b, com migration própria. **Q-4:** aceita, `lead_notes` não ganha coluna e a regra dela fica para a T4b | `02-design.md` §6 (Q-1 a Q-4 respondidas), §4 (`lead_notes`) e `04-tarefas.md` (T6 **entra**, não depende mais de aprovação) | ✅ 2026-12-02 |

## Perguntas de `02-design.md` §6
| ID | Resposta | Onde vale |
|---|---|---|
| Q-1 | **Aceita.** Histórico de `handoff` por contato fica `null` | T2 (o backfill não resolve `ref_kind='contact'`) e T4b (`manager`+) |
| Q-2 | **Aceita.** `appointment_*` seguem `calendar_appointments` | Fora de `AVISOS_DE_CONVERSA`; regra na T4b |
| Q-3 | **Aceita.** Recriar a função de `routing_unassigned` na **T6** | `04-tarefas.md` T6 deixa de ser condicional |
| Q-4 | **Aceita.** `lead_notes` sem coluna, regra na T4b. **Qual lead rege a nota de um contato com vários leads segue em aberto e é problema da T4b**, não desta spec | T4b |

Nenhuma pergunta desta spec resta aberta para a **T3.3b**. A **P-C** (`demandas`) continua com o dono e bloqueia só a policy de
`demandas` na T4b.

## Resultado da T0 (2026-12-02, em `10af0d5`; só leitura)
- **(i) `job_dead`: os emissores de infraestrutura NÃO têm conversa, mas há UM emissor que tem. CORRIGIDO em 2026-12-02 (a primeira versão desta linha dizia "nenhum emissor" e estava errada).** `queue/queue.ts:317` e `:416` gravam `ref_kind='job_queue'` (id do job); `cron/scheduler.ts:179`, `'cron_jobs'`; a função SQL `fn_followup_inline_settle`, `'job_queue'`. **Mas `lib/atendimento/aviso-caso-obsoleto.ts` (resposta humana a um caso cujo atendimento mudou) abre um `job_dead` com `ref_kind='conversation'` e `ref_id` = a conversa do caso.** A T0 original só varreu os `insert` diretos (SQL e `from().insert`) e perdeu os chamadores de `insertInboxItem`; **quem achou foi a varredura de AST do PR do código**, na primeira rodada. `job_dead` continua MISTO e fora de `AVISOS_DE_CONVERSA`, e esse emissor passou a gravar a conversa (CA-3).
- **(ii) `handoff` por contato: a conversa ESTÁ no escopo dos dois emissores.** `human-handoff.ts` tem `ids.conversationId` (usado no mesmo arquivo na atividade, `:207`) e grava `ref_kind='contact'`, `ref_id=ids.leadId`; `orchestrator.ts` tem `input.conversationId` e grava `ref_kind='contact'`. **CA-9 é viável**: gravam a conversa em `conversation_id` mantendo `ref_kind`/`ref_id` e o dedupe por contato.
- **(iii) Sem conversa:** `desfecho-do-envio.ts:201` grava `ref_kind` **e** `ref_id` nulos quando não há conversa (nunca um `ref_kind='conversation'` com `ref_id` nulo). `recover-stuck-messages/route.ts:179` grava `ref_kind='conversation'` **sempre**, e `ref_id` pode ser nulo (`mensagens[0]?.conversation_id ?? null`).
- **Achado novo, não resolvido aqui (fora do escopo congelado): o aviso do `recover-stuck-messages` é UM por organização por rodada, agregando N mensagens, e guarda só a conversa da PRIMEIRA** (`mensagens[0]`). Gravar essa conversa em `conversation_id` mantém exatamente a semântica que `ref_id` já tem; mas, na T4b, o aviso passa a seguir a visibilidade de UMA conversa que representa N. O corpo não carrega texto de conversa (só a contagem). Fica registrado para a T4b decidir; **não abri issue** (decisão do dono se vale).
- **(iv) Contagem num banco de dev** (`deskcomm-fresh`, 6 avisos): `qr_rescan`/`channel_session` 2, `conhecimento_nao_indexado`/`ai_knowledge_source` 1, `channel_number_alert`/`channel_session` 1, `capabilities_missing`/`conversation` **1** (resolvível: a conversa existe e é da mesma organização), `handoff`/`contact` **1** (fica `null`, Q-1). O índice único `conversations_id_organization_id_key` existe (0245). **Proporção real numa instalação de cliente: NÃO MEDIDA.**

## O que o PR 1 (banco) mediu e provou
- **Vermelho antes do código:** 22 dos 23 casos reprovavam, todos com a mesma causa certa (o apêndice da 0250 ausente do `baseline.sql`); o que passava era a sanidade do conjunto semeado.
- **Verde:** 23 de 23, com o `test-db` aplicando o baseline em modo install (`ON_ERROR_STOP=1`) e em modo update (re-aplicado, `ON_ERROR_STOP=1`); `tsc` limpo.
- **Sabotagens, todas pegas (6):**
  - backfill sem `conversation_id is null` → 1 caso (a linha já preenchida é reescrita);
  - `on delete cascade` → 2 casos (CA-6);
  - backfill que também resolve `ref_kind='contact'` (palpite) → 1 caso, o controle (5) do `handoff`;
  - FK simples, sem a organização → 3 casos (CA-5, insert e update; CA-6, a definição da FK);
  - backfill sem a organização → **20 casos reprovam, mas por aborto**: o `UPDATE` esbarra na própria FK composta (`violates foreign key constraint`) e o bloco inteiro cai. Ou seja, **filtro e FK são duas camadas e uma cobre a outra**;
  - **as duas juntas** (sem o filtro e com a FK enfraquecida) → 5 casos, e aí o filtro é vigiado sozinho: o caso (2), conversa de outra organização, e o (10), aviso de plataforma, gravam a conversa errada e reprovam pelo motivo certo.
- **Uma sabotagem teve de ser refeita:** a primeira rodada da FK simples não produziu nenhuma linha de `Tests` (ambiente), e repeti isolada antes de contá-la.

### Desvios da spec (PR 1)
1. **CA-8 por texto, não por catálogo:** a spec dizia comparar `pg_policy`/`pg_proc` antes e depois do apêndice. O baseline que sobe o banco de teste já contém o apêndice, então o "antes/depois" compararia um estado consigo mesmo. O invariante varre o TEXTO do bloco (sem função, gatilho, policy, grant, `security definer`, `check (`) e confere que ele não toca `agent_inbox_items_kind_check`.
2. **CA-3, CA-4, CA-7 e CA-9** (emissores, gate de compilação, lista de kinds) **não estão neste PR**: são da T4 e T5, no PR do código.

## O que o PR 2 (código) mediu e provou
- **Emissores que gravam a conversa (T4 e T5, um commit cada):** `insertInboxItem` (união discriminada: os cinco kinds sempre de conversa EXIGEM `conversationId`, `null` explícito grava e loga `inbox.aviso_sem_conversa`); `capabilities_missing`; `promise_unfulfilled` (dois emissores, forçados pelo compilador); `handoff` do motor, do orquestrador e o de urgência (dedupe **continua por contato**); `message_send_stuck` (cron e automação); `snooze_expired`; e o `job_dead` de resposta a caso obsoleto (achado da varredura).
- **O compilador pegou exatamente os dois emissores de `promise_unfulfilled`** ao ligar o gate, e nenhum outro: confirma que só eles usam `insertInboxItem` com um kind sempre de conversa.
- **Sabotagens de código, todas pegas (9):** `insertInboxItem` sem gravar (3 casos); `handoff` do motor sem a conversa (1); do orquestrador sem a coluna (1); `snooze_expired` com `null` (1); `message_send_stuck` do cron com `null` (2) e o da automação (1); caso obsoleto sem a conversa (2, unitário e varredura); `capabilities_missing` sem a coluna (1); **`handoff` de urgência sem a conversa (1, só a varredura de AST o vigia)**.
- **T6 (`fn_routing_unassigned_notice`, migration `0251`), 3 sabotagens:** o `insert` sem a conversa (3 casos) e o conflito sem curar a coluna (2) são pegos pelo motivo certo. **A terceira, revogar só de `authenticated` (deixando PUBLIC e anon), é pega SÓ pelo teste "a migration e o apêndice dizem a mesma coisa"**, e não pelos testes de privilégio nem pela varredura de funções expostas: o bloco `VARREDURA anon` do baseline roda DEPOIS e re-revoga `anon` e `PUBLIC` de toda função `security definer`, então o estado final dos privilégios fica correto de qualquer jeito. Os testes de privilégio provam o ESTADO FINAL, não que a migration revoga por si; quem aplicasse só a migration (sem o baseline) dependeria do `revoke` dela.
- **Banco:** `test:db` nos três arquivos (invariante novo, `channel-routing`, `hardening-definer-varredura`): 31 de 31, baseline em install e em update (`ON_ERROR_STOP=1`). `capacidades-ausentes` (o SQL cru de `capabilities_missing` num Postgres real, com a FK composta): 6 de 6.
- **Unitários:** 58 testes nos arquivos tocados; `mapas-de-arquitetura` 120 de 120; `tsc` e `eslint` limpos. **A suíte completa fica com o CI.**

### Desvios da spec (PR 2)
1. **CA-3 por três meios, não só "um teste por emissor":** os emissores EXPORTÁVEIS têm teste direto (capabilities, handoff do motor e do orquestrador, automação, cron de snooze, cron de recover-stuck, caso obsoleto). Os que vivem DENTRO de `executarTurnoDoAgente` (`promise_unfulfilled` e o `handoff` de urgência) não são testáveis em unidade: ficam sob o compilador e a **varredura de AST** (`tests/unit/avisos-de-conversa-emissores.test.ts`), que reprova todo emissor novo que cite `ref_kind=conversation` sem gravar a coluna. Limite declarado dela: lê LITERAIS.
2. **Lista de kinds por constante, em arquivo novo** (`lib/inbox/aviso-de-conversa.ts`), e não dentro de `inbox-destino.ts`, para não colidir com o #198 (Sciuba), que mexe naquele arquivo.
3. **`job_dead` ganhou um emissor com conversa** (ver a correção da T0 acima); continua fora do gate de compilação.

### Achado posterior (2026-12-04): a fusão do nono dígito (0198) também anulava esta coluna
`agent_inbox_items.conversation_id` tem `on delete set null (conversation_id)`, e o `delete from public.conversations` do bloco da 0198
a anulava quando o contato de 12 dígitos era fundido no de 13. O CA-6 prova que a linha sobrevive ao apagar a conversa, não que a ligação
sobrevive à fusão. Corrigido no bloco da 0198 do `baseline.sql` (o mesmo PR da pendência da T3.3), com o teste
`tests/invariants/nono-digito-reaponta-conversa.test.ts`.

## Aprovação
- [ ] Revisor registrou a aprovação (data, review, SHA).
