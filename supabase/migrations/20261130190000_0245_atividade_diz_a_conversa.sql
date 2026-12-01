-- PRD-01 / #67, T3.3 (decisão F6-2 do dono, 2026-11-27). A atividade da linha do tempo do lead passa a dizer de qual
-- CONVERSA veio: `crm_lead_activities.conversation_id`, com FK composta, índice parcial e o backfill do histórico.
-- Spec: docs/specs/sdd/67-t3-3-atividade-diz-a-conversa/ (aprovada pelo Sciuba em 2026-11-30).
--
-- ESTA MIGRATION SÓ GRAVA. Nenhuma policy, função, gatilho ou grant muda: a regra que LÊ a coluna é a RLS da T4b. O que o
-- backfill não resolve fica `null`, e a regra do dono dá a atividade conversacional sem origem só a `manager`+.
--
-- A organização é garantida pela FK COMPOSTA (Q-1, decisão do dono): conversa de outra organização é recusada pelo banco
-- (23503) sem gatilho, e uma FK não passa pela RLS de quem insere. Por isso o `agent` que acabou de TRANSFERIR a conversa, e
-- já não a vê, consegue gravar a atividade da própria transferência. (A versão com gatilho perdia essa linha: review do #158.)
--
-- Sem `CHECK` em `type` nem exigindo a conversa: a coluna `type` é de vocabulário ABERTO (`CLAUDE.md`), e um clone com
-- atividade legada quebraria o `update.sh`.
--
-- Idempotente e auto-curativa: re-aplicar pelo `update.sh` não muda linha preenchida, não duplica índice nem constraint.

-- 1) O que a FK composta referencia. A chave primária já é única; este índice só dá o PAR (id, organization_id).
--    `create index` comum, não `concurrently`: o runner envolve a migration em transação. Custo em volume NÃO medido.
create unique index if not exists conversations_id_organization_id_key
  on public.conversations (id, organization_id);

-- 2) A coluna, sem FK ainda.
alter table public.crm_lead_activities
  add column if not exists conversation_id uuid;

-- 3) A FK composta, entrando NOT VALID (sem varrer a tabela), como a T4a fez com `conversations.department_id`: o
--    `add constraint ... foreign key` comum varre a tabela inteira segurando um lock que bloqueia escrita em `conversations`,
--    e `conversations` tem escrita a cada mensagem. `on delete set null (conversation_id)` (pg15, o nosso piso): sem a
--    lista de colunas o `set null` atingiria também `organization_id`, que é `not null`, e apagar a conversa falharia.
--    O `null` é o lado SEGURO aqui (vira `manager`+); `cascade` apagaria a história do lead (anti-pattern nº 7).
do $$ begin
  if not exists (select 1 from pg_constraint
                  where conname = 'crm_lead_activities_conversation_fkey'
                    and conrelid = 'public.crm_lead_activities'::regclass) then
    alter table public.crm_lead_activities
      add constraint crm_lead_activities_conversation_fkey
      foreign key (conversation_id, organization_id)
      references public.conversations (id, organization_id)
      on delete set null (conversation_id)
      not valid;
  end if;
end $$;

-- VALIDATE depois, num comando separado: fora de uma transação única ele usa um lock que não bloqueia leitura nem escrita.
-- A coluna acabou de nascer, toda nula (uma FK não valida `null`), então não há dado legado que a reprove. Só roda se ainda
-- não foi validada: re-aplicar é um no-op.
do $$ begin
  if exists (select 1 from pg_constraint
              where conname = 'crm_lead_activities_conversation_fkey'
                and conrelid = 'public.crm_lead_activities'::regclass
                and not convalidated) then
    alter table public.crm_lead_activities validate constraint crm_lead_activities_conversation_fkey;
  end if;
end $$;

-- 4) Índice parcial: só as linhas conversacionais o pagam, e é o que a policy da T4b vai usar.
create index if not exists idx_lead_activities_conversation
  on public.crm_lead_activities (conversation_id)
  where conversation_id is not null;

-- 5) BACKFILL do histórico: três instruções, em ordem de confiança, uma por origem, sem laço por linha. Cada uma só grava
--    a conversa se ela EXISTE e é da MESMA organização da atividade, e só onde `conversation_id is null` (é o que torna a
--    re-aplicação um no-op). NUNCA um palpite: não se procura "a conversa do contato" nem "a mais recente", porque mais de
--    uma conversa por contato é possível e adivinhar mostraria a atividade à equipe errada. O que não casa fica `null`.
--    A conversão para uuid fica DENTRO do `case when <regex>`: o planejador pode avaliar o cast antes do filtro, e um
--    `payload.conversation_id` que não é uuid derrubaria a migration inteira num clone com dado sujo.
--    `followup_scheduled` está na lista, mas nenhuma das três origens o alcança no histórico real (o do caminho da IA tem
--    `source_id` nulo e o do CRM tem o id do lead); só as linhas NOVAS do caminho da IA terão a conversa, pelo emissor.

-- 5.1) Pelo `payload.conversation_id`.
update public.crm_lead_activities a
   set conversation_id = c.id
  from public.conversations c
 where a.conversation_id is null
   and a.type = any (array['ai_turn', 'handoff_triggered', 'handoff_resolved', 'conversation_claimed',
                           'conversation_transferred', 'conversation_released', 'conversation_ai_paused', 'followup_scheduled'])
   and c.id = (case when (a.payload ->> 'conversation_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    then (a.payload ->> 'conversation_id')::uuid end)
   and c.organization_id = a.organization_id;

-- 5.2) Pelo `source_id`, só nos módulos que o apontam para a conversa.
update public.crm_lead_activities a
   set conversation_id = c.id
  from public.conversations c
 where a.conversation_id is null
   and a.type = any (array['ai_turn', 'handoff_triggered', 'handoff_resolved', 'conversation_claimed',
                           'conversation_transferred', 'conversation_released', 'conversation_ai_paused', 'followup_scheduled'])
   and a.source_module in ('human-handoff', 'escalacao.retomada', 'inbox.comando')
   and c.id = a.source_id
   and c.organization_id = a.organization_id;

-- 5.3) O `ai_turn` grava no `source_id` o id do JOB, e a conversa só chega por `job_queue.payload`; o job pode já ter sido
--      expurgado pela retenção, e então a linha fica `null` (é o desenho: vira `manager`+).
update public.crm_lead_activities a
   set conversation_id = c.id
  from public.job_queue j, public.conversations c
 where a.conversation_id is null
   and a.type = 'ai_turn'
   and j.id = a.source_id
   and c.id = (case when (j.payload ->> 'conversation_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    then (j.payload ->> 'conversation_id')::uuid end)
   and c.organization_id = a.organization_id;
