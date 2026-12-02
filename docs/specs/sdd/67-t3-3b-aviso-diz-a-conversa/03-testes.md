# 03 — Testes

Cada critério de `01-requisitos.md` tem um dono de prova. **A suíte completa fica com o CI** (`verify`, `invariants`);
localmente roda-se só o que a tarefa muda. Banco de teste: o `scripts/test-db.sh` (Postgres efêmero, `baseline.sql`
em install e update).

| CA | Prova | Onde | Como falha (sabotagem a medir) |
|---|---|---|---|
| CA-1 | Invariante `aviso-diz-a-conversa`: monta avisos das 5 situações — (1) `ref_kind='conversation'` com conversa da organização; (2) `ref_kind='conversation'` com conversa **de outra organização** e com `ref_id` **inexistente**; (3) `ref_kind='contact'`; (4) `ref_kind='organization'`/`ai_budget`/`channel_session`; (5) `ref_kind='appointment'` — roda o bloco do backfill e confere linha a linha | `tests/invariants/aviso-diz-a-conversa.test.ts` | Trocar o `where` do `UPDATE` para ignorar a organização: o caso (2) passa a preencher e o teste reprova |
| CA-2 | O mesmo arquivo roda o apêndice duas vezes (install e update) e compara o `md5` das linhas já preenchidas | idem | Remover `and i.conversation_id is null`: a 2ª aplicação sobrescreve e reprova |
| CA-3 | Um teste por emissor da lista de `02-design.md` §1.1 (`pg` falso e `admin` falso): **grava a conversa** e **o dedupe segue pelo mesmo critério** (2 chamadas no mesmo episódio ⇒ 1 insert). Falso **duplo** (pg e supabase-js) onde o emissor escolhe um ou outro | `lib/**/*.test.ts` co-localizado, um por emissor | Esquecer o argumento no emissor: o teste reprova (**nomeado**, não genérico) |
| CA-4 | Teste de tipo (`expectTypeOf` / `@ts-expect-error`) para os 5 kinds sem `conversationId`; e teste de runtime: `null` explícito loga `inbox.aviso_sem_conversa` **e grava** | `lib/agent-engine/db/repository.test.ts` | Remover a união discriminada: o `@ts-expect-error` deixa de ser erro e o `typecheck` reprova |
| CA-5 | Banco: insert/update com conversa de **outra** organização ⇒ `23503`. **Sessão real** (`set local role authenticated` + claims) de um `agent` que **não vê** a conversa insere um aviso `next_action_ambiguous` da própria organização: passa. (O defeito que a T3.3 mediu na versão com gatilho; fica como regressão) | invariante do CA-1 | Trocar a FK composta por simples: o cruzado deixa de dar `23503` |
| CA-6 | Apagar a conversa deixa `conversation_id = null` e a linha viva | invariante do CA-1 | `on delete cascade` no lugar de `set null (conversation_id)`: a linha some e reprova |
| CA-7 | Teste unitário lê `POLITICAS_DE_AVISO` e compara com `AVISOS_DE_CONVERSA` e a lista de mistos | `tests/unit/avisos-de-conversa.test.ts` | Incluir kind novo só em `POLITICAS_DE_AVISO`: reprova até a classificação |
| CA-8 | O invariante compara `pg_policy`, `pg_proc` (assinatura e `prosrc`), `pg_trigger` e `role_table_grants` de `agent_inbox_items` **antes e depois** do apêndice | invariante do CA-1 | Qualquer `create policy` no apêndice reprova |
| CA-9 | Teste dos dois emissores de `handoff` com `ref_kind='contact'`: gravam `conversation_id` **e** `ref_kind`/`ref_id` do contato; o dedupe continua pelo contato | testes de `human-handoff` e `orchestrator` | Passar o dedupe para a conversa: um contato com 2 conversas abre 2 avisos e reprova |

## Condições
- **Vermelho pelo motivo certo primeiro** (T1 de `04-tarefas.md`): cada teste é visto falhar antes da migration/código, e
  o motivo é conferido (coluna inexistente, não erro de sintaxe do teste).
- **Controle negativo** do CA-1: uma linha de `ref_kind='contact'` que o backfill **não** pode tocar.
- **Colunas fora do invariante de vocabulário:** `agent_inbox_items.kind` **já** tem `CHECK` e já está em
  `tests/invariants/vocabulario-banco-x-typescript.test.ts`; esta tarefa **não** o altera. `conversation_id` não tem CHECK.
- **NÃO MEDIDO:** contagem de linhas por situação numa instalação real (só na T3.2 (iv)); o plano de `explain` do
  índice parcial (é da T4b, que escreve a policy que o usa).
