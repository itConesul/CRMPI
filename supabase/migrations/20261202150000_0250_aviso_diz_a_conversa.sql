-- PRD-01 / #67, T3.3b (decisão F6-1 do dono, 2026-11-27). O aviso da Central (`agent_inbox_items`) passa a dizer de qual CONVERSA
-- veio: `agent_inbox_items.conversation_id`, com FK composta, índice parcial e o backfill do histórico.
-- Spec: docs/specs/sdd/67-t3-3b-aviso-diz-a-conversa/ (aprovada pelo Sciuba em 2026-12-02; Q-1 a Q-4 aceitas pelo dono).
--
-- ESTA MIGRATION SÓ GRAVA. Nenhuma policy, função, gatilho, grant ou CHECK muda: a regra que LÊ a coluna é a RLS da T4b. O que o
-- backfill não resolve fica `null`, e a regra do dono dá o aviso de conversa sem origem só a `manager`+.
--
-- O backfill tem UMA origem, `ref_kind = 'conversation'` (o `ref_id` É a conversa). Duas origens parecidas ficam de FORA de
-- propósito, e cada uma é decisão do dono: `ref_kind = 'contact'` (o `handoff`) não se resolve pelo contato, porque o contato
-- pode ter conversas em setores diferentes e adivinhar mostraria o aviso à equipe errada (Q-1); `ref_kind = 'appointment'` não
-- se resolve pela conversa do compromisso, e segue a regra de `calendar_appointments` na T4b (Q-2).
--
-- A organização é garantida pela FK COMPOSTA, sem gatilho: conversa de outra organização é recusada pelo banco (23503), e uma FK
-- não passa pela RLS de quem insere (o defeito que a versão com gatilho teve na T3.3). `organization_id` é NULÁVEL nesta tabela
-- (avisos de plataforma): com `MATCH SIMPLE`, a FK não é verificada quando ele é nulo, e essas linhas nunca têm conversa.
--
-- Sem `CHECK`: `kind` já tem o dele, com dono e guarda próprios (`agent_inbox_items_kind_check`), e esta migration não o toca.
--
-- Idempotente e auto-curativa: re-aplicar pelo `update.sh` não muda linha preenchida, não duplica índice nem constraint.

-- 1) O que a FK composta referencia. A chave primária já é única; este índice só dá o PAR (id, organization_id). Já existe desde a
--    0245; repetir com `if not exists` é o que deixa esta migration não depender da ordem de aplicação.
create unique index if not exists conversations_id_organization_id_key
  on public.conversations (id, organization_id);

-- 2) A coluna, sem FK ainda.
alter table public.agent_inbox_items
  add column if not exists conversation_id uuid;

-- 3) A FK composta, entrando NOT VALID (sem varrer a tabela): o `add constraint ... foreign key` comum varre a tabela inteira
--    segurando um lock que bloqueia escrita em `conversations`, e `conversations` tem escrita a cada mensagem.
--    `on delete set null (conversation_id)` (pg15, o nosso piso): sem a lista de colunas o `set null` atingiria também
--    `organization_id`, e apagar a conversa quebraria o aviso. O `null` é o lado SEGURO aqui (vira `manager`+); `cascade`
--    apagaria o aviso, que existe justamente para a equipe ver o que aconteceu (anti-pattern nº 7).
do $$ begin
  if not exists (select 1 from pg_constraint
                  where conname = 'agent_inbox_items_conversation_fkey'
                    and conrelid = 'public.agent_inbox_items'::regclass) then
    alter table public.agent_inbox_items
      add constraint agent_inbox_items_conversation_fkey
      foreign key (conversation_id, organization_id)
      references public.conversations (id, organization_id)
      on delete set null (conversation_id)
      not valid;
  end if;
end $$;

-- VALIDATE depois, num comando separado: fora de uma transação única ele usa um lock que não bloqueia leitura nem escrita.
-- A coluna acabou de nascer, toda nula (uma FK não valida `null`), então não há dado legado que a reprove. Só roda se ainda não
-- foi validada: re-aplicar é um no-op.
do $$ begin
  if exists (select 1 from pg_constraint
              where conname = 'agent_inbox_items_conversation_fkey'
                and conrelid = 'public.agent_inbox_items'::regclass
                and not convalidated) then
    alter table public.agent_inbox_items validate constraint agent_inbox_items_conversation_fkey;
  end if;
end $$;

-- 4) Índice parcial: só as linhas de conversa o pagam, e é o que a policy da T4b vai usar.
create index if not exists idx_agent_inbox_items_conversation
  on public.agent_inbox_items (organization_id, conversation_id)
  where conversation_id is not null;

-- 5) BACKFILL do histórico: UMA instrução, sem laço por linha. Só grava a conversa se ela EXISTE e é da MESMA organização do
--    aviso, e só onde `conversation_id is null` (é o que torna a re-aplicação um no-op). NUNCA um palpite: não se procura "a
--    conversa do contato" nem "a mais recente". `ref_id` é `uuid` nesta tabela, então não há cast que um texto legado possa
--    derrubar. Aviso de plataforma (`organization_id` nulo) não casa com nenhuma conversa e fica `null`.
update public.agent_inbox_items i
   set conversation_id = c.id
  from public.conversations c
 where i.conversation_id is null
   and i.ref_kind = 'conversation'
   and c.id = i.ref_id
   and c.organization_id = i.organization_id;
