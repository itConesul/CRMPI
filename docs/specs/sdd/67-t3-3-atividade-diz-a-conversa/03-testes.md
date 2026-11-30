# 03 — Testes e provas

## Matriz de aceite
| Critério | Prova | Tipo | Arquivo / comando | Evidência |
|---|---|---|---|---|
| CA-1 | Banco com atividades dos **8 tipos** (os sete mais `followup_scheduled`, cujo histórico fica sempre `null`: **tanto o da IA quanto o do CRM**, que o backfill não toca, e que a T4b separa por `source_id`) nas **5 situações** de origem, mais as sujas: (1) `payload.conversation_id` válido; (2) `source_id` de módulo que aponta conversa; (3) `ai_turn` com `job_queue` vivo; (4) `ai_turn` com job **expurgado** (fica `null`); (5) **sem origem nenhuma** (`null`); (6) `payload.conversation_id` que **não é uuid** (não derruba, fica `null`); (7) conversa **inexistente**; (8) conversa de **outra organização**; (9) tipo **não** conversacional com `payload.conversation_id` (**não é tocado**). Depois do backfill, cada linha tem a conversa certa ou `null` | invariante (`pnpm test:db`) | `tests/invariants/atividade-diz-a-conversa.test.ts` (a criar) | a preencher |
| CA-2 | Aplicar a migration **e** o apêndice do baseline duas vezes: a 2ª não muda nenhuma linha preenchida, não duplica índice nem constraint (o índice único em `conversations`, a FK composta e o índice parcial) e não falha. `install` com `ON_ERROR_STOP=1` e `update` sem a flag, **num banco com as atividades de CA-1 já criadas** | invariante + baseline | `tests/invariants/atividade-diz-a-conversa.test.ts`; `pnpm test:db` (modo install e update) | a preencher |
| CA-3 | Cada um dos **seis emissores** grava `conversation_id` na linha nova: `human-handoff`, `retomada`, `atividade-de-comando` (os 4 tipos), `inbound-turn` (`ai_turn`), `orchestrator` e `schedule-followup` (`followup_scheduled`, **caminho da IA**: este é o teste que o compilador não substitui, RF-7) | unit com cliente falso | `lib/leads/activity-emitter.test.ts` (existe), `lib/agent-engine/agent/human-handoff.test.ts`, `lib/escalacao/retomada.test.ts`, `lib/inbox/atividade-de-comando.test.ts`, `lib/ai/handoff/orchestrator.test.ts`, `lib/agent-engine/agent/schedule-followup.test.ts` (os que não existirem, **a criar**) | a preencher |
| CA-4 | **Para os sete tipos** (exemplo `ai_turn`; **`followup_scheduled` fica de fora**, RF-7): `emitLeadActivity({ type: "ai_turn", … })` **sem** `conversationId` **não compila** (`@ts-expect-error` no teste, que vira erro se o tipo afrouxar); forçado com `as never`, `buildLeadActivityRow` devolve a linha com `conversation_id: null` e o logger recebe `atividade_conversacional_sem_conversa` com **tipo e módulo e nada mais** | unit + `pnpm typecheck` | `lib/leads/activity-emitter.test.ts` | a preencher |
| CA-5 | `insert` com `conversation_id` de **outra organização** é recusado pelo banco pela **FK composta** (`foreign_key_violation`, `23503`); com conversa da mesma organização passa; com `null` passa. **O mesmo** num `UPDATE` da coluna. **E, como `authenticated` com sessão real** (`set local role authenticated` + claims do JWT, **não** cliente falso nem sem sessão), um `agent` **que não vê a conversa** — `visibility_mode` `own` ou `own_and_unassigned`, conversa já transferida a outra pessoa — **consegue** inserir a atividade da própria transferência; o mesmo vale para o `release` (que o revisor só **deduziu**, e este teste mede). Este segundo caso é **teste de regressão** do defeito do gatilho: passa por construção com a FK, e tem de continuar passando | invariante | `tests/invariants/atividade-diz-a-conversa.test.ts` | a preencher |
| CA-6 | `delete from conversations` (como `service_role`) **não** apaga a atividade: a linha fica com `conversation_id = null` e o resto intacto | invariante | `tests/invariants/atividade-diz-a-conversa.test.ts` | a preencher |
| CA-7 | A lista de tipos usada pelo backfill (extraída do SQL do baseline) **é igual** a `ATIVIDADES_DE_CONVERSA`, **e** todo item é um `ActivityType` | invariante (lê o `baseline.sql`) + unit | `tests/invariants/atividade-diz-a-conversa.test.ts`, `tests/unit/atividades-de-conversa.test.ts` (a criar) | a preencher |
| CA-9 | **Os dois caminhos de `followup_scheduled` são distinguíveis pela linha (RF-10).** Caminho da **IA** (`schedule-followup`): a linha sai com **`source_id` nulo** e `conversation_id` da conversa. Caminho do **CRM** (`agendaRetornoNoCrm` → `registraAtividade`): **`source_id` = id do lead** e **`conversation_id` nulo**. O teste do CRM afirma também que o logger **não** recebe `atividade_conversacional_sem_conversa` | unit com cliente falso | `lib/agent-engine/agent/schedule-followup.test.ts`, `lib/followup/retorno-crm.test.ts` (os que não existirem, **a criar**) | a preencher |
| CA-8 | O diff do PR de código **não toca** `supabase/**` além da migration, do `baseline.sql` e do `MANIFEST.md`; **não** cria nem altera policy, função, gatilho, grant, rota ou tela. `tests/invariants/hardening-definer-varredura.test.ts` segue verde (nenhuma função nova em `public`) | revisão (`git diff --stat`) + invariante existente | descrito no PR | a preencher |

Tipos: `unit` (`pnpm test:unit`, **sem caminho**) · `invariante` (`pnpm test:db`) · `revisão`.

## O que esta spec NÃO prova
- **A proporção real de atividades sem origem** numa instalação: o banco de desenvolvimento não tem dado de produção. CA-1
  prova que o backfill **casa o que tem origem** e **deixa `null` o que não tem**, não quantas linhas reais caem em cada caso.
- **O custo do backfill e dos índices em volume** (o parcial e o **único em `conversations`**). Nenhum teste mede tempo com
  milhões de linhas, e o **modo update** da FK composta tampouco foi medido (R-5).
- **Que a regra de visibilidade usa a coluna.** É a T4b; aqui só se grava.

## Sabotagem (o teste vigia?)
Cada teste é visto **vermelho pelo motivo certo** antes do código, e **sabotado** depois:
- **CA-1:** remover o `case when <regex>` antes do `cast` → a linha com `conversation_id` que não é uuid derruba o backfill.
  Remover o `and c.organization_id = a.organization_id` → a conversa de outra organização é gravada. Trocar o 3º `UPDATE` por
  "a conversa mais recente do contato" → a linha sem origem deixa de ser `null`.
- **CA-2:** tirar `where conversation_id is null` → a 2ª aplicação reescreve linhas preenchidas.
- **CA-3:** um emissor deixa de passar a conversa → a linha nova nasce `null` e o teste daquele emissor reprova.
- **CA-4:** afrouxar a união discriminada para `conversationId?: string` → o `@ts-expect-error` deixa de ser erro e o teste reprova.
- **CA-9:** o caminho do CRM passa a gravar `sourceId: null` → o teste dele reprova (as duas populações deixariam de ser separáveis
  pela linha); o caminho da IA passa a gravar `sourceId` com o id do lead → o teste dele reprova. **Esta spec prova a marca; ela
  não prova a regra da T4b que a usa** (o teste da T4b é dela).
- **CA-5:** trocar a FK composta por uma **simples** (sem `organization_id`) → o `insert` cruzado passa. Trocar a FK por
  um gatilho que consulta `conversations` sob a RLS de quem insere → o `insert` do `agent` que não vê a conversa é recusado
  (é o defeito do #158, e o caso de regressão tem de reprovar **por ele**). *(A sabotagem "tirar o `security definer`" da
  versão `7fa81ab` saiu: não há mais `definer`.)*
- **CA-6:** trocar `on delete set null (conversation_id)` por `on delete set null` (sem a lista) → apagar a conversa falha por
  tentar anular `organization_id`; trocar por `cascade` → a atividade some junto com a conversa.
- **CA-7:** acrescentar um tipo ao SQL do backfill sem acrescentá-lo à constante → o invariante reprova.

## Prova do alvo (medição, não teste)
Antes do PR de código, na **T0**: (a) o **payload** dos tipos de `ActivityType` que ninguém leu (a **Q-3** está decidida; o
revisor leu `send_vetoed`, `promise_unowned`, `next_action_*`, `note` e `followup_scheduled`; **`followup_cancelled`** e quem o
escreve **ninguém mediu**), e **o chamador de `schedule-followup`** (a conversa está no escopo dele?). O `retorno-crm.ts:392`
**não é mais pergunta**: está decidido (RF-10). (b) quantas atividades dos oito tipos existem no banco de
desenvolvimento e no `deskcomm-fresh`, por situação de origem, **com a consulta da T3.2 (iv)**, só leitura (`begin read only` +
`rollback`). Os números entram em `05-revisao.md` **como medidas de ambiente de desenvolvimento**, nunca como proporção de produção.

## Gates antes do PR de código
- [ ] `pnpm typecheck`
- [ ] `pnpm lint`
- [ ] `pnpm test:unit` (suíte inteira, **rodapé conferido** contra `grep FAIL`, ver `CLAUDE.md`)
- [ ] `pnpm test:db` (**completo**: migration nova, baseline em modo install e update, e o invariante novo)
- [ ] Baseline validado num `pgvector/pgvector:pg15` descartável, **install** (`ON_ERROR_STOP=1`) e **update**, com dado povoado
- [ ] `lib/database.types.ts` regenerado
- [ ] `pnpm release:conferir` (fragmento `nada_mudou`: nenhuma consequência visível ao operador)
