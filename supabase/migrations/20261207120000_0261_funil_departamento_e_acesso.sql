-- 0261 — Funil pertence a um departamento; acesso a funil por pessoa; gerente por unidade (spec 263, PR3)
--
-- Só ESTRUTURA e GUARDA. Nenhuma policy existente muda e nenhuma função de visibilidade é tocada: quem passa a usar
-- estas tabelas para decidir quem vê o quê é o PR4b, atrás do interruptor `settings.unit_access.enabled` (desligado de
-- fábrica). Com tudo nulo/vazio, o comportamento é o de hoje. Docs: docs/specs/sdd/263-unidades-departamentos-funis/02-design.md §3.1.
--
--  * `crm_pipelines.department_id` — nulo = "funil sem departamento" (dado antigo; falha aberta no PR4b). FK composta
--    `(department_id, organization_id)` NO ACTION: apagar departamento com funil falha, nunca solta o funil em silêncio.
--    `unique (id, organization_id)` e `unique (id, department_id)` são alvos das FKs compostas (aqui e no PR6).
--  * `user_pipeline_access` — N:N pessoa↔funil ("este atendente vê este funil"). Apagar o funil ou tirar a pessoa da
--    organização leva a linha junto (cascade): é relação, não histórico.
--  * `manager_units` — N:N gerente↔unidade ("este gerente gerencia esta unidade"). Só guarda; vale a partir do PR4b.
-- RLS por comando: membro lê as PRÓPRIAS linhas, manager e admin leem todas; escrita só `admin` (Q-7).

alter table public.crm_pipelines add column if not exists department_id uuid;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'crm_pipelines_id_org_key'
                  and conrelid = 'public.crm_pipelines'::regclass) then
    alter table public.crm_pipelines add constraint crm_pipelines_id_org_key unique (id, organization_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'crm_pipelines_id_department_key'
                  and conrelid = 'public.crm_pipelines'::regclass) then
    alter table public.crm_pipelines add constraint crm_pipelines_id_department_key unique (id, department_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'crm_pipelines_department_fk'
                  and conrelid = 'public.crm_pipelines'::regclass) then
    alter table public.crm_pipelines add constraint crm_pipelines_department_fk
      foreign key (department_id, organization_id)
      references public.departments (id, organization_id) not valid;
  end if;
end $$;
-- A coluna é nova e toda nula: a validação não varre nada relevante.
alter table public.crm_pipelines validate constraint crm_pipelines_department_fk;

create index if not exists idx_crm_pipelines_department
  on public.crm_pipelines (organization_id, department_id) where department_id is not null;

create table if not exists public.user_pipeline_access (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  pipeline_id     uuid not null,
  user_id         uuid not null,
  granted_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  primary key (pipeline_id, user_id),
  foreign key (pipeline_id, organization_id)
    references public.crm_pipelines (id, organization_id) on delete cascade,
  foreign key (organization_id, user_id)
    references public.user_organizations (organization_id, user_id) on delete cascade
);
create index if not exists idx_user_pipeline_access_user on public.user_pipeline_access (organization_id, user_id);

create table if not exists public.manager_units (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  unit_id         uuid not null,
  user_id         uuid not null,
  granted_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  primary key (unit_id, user_id),
  foreign key (unit_id, organization_id)
    references public.organization_units (id, organization_id) on delete cascade,
  foreign key (organization_id, user_id)
    references public.user_organizations (organization_id, user_id) on delete cascade
);
create index if not exists idx_manager_units_user on public.manager_units (organization_id, user_id);

do $rls$
declare t text;
begin
  foreach t in array array['user_pipeline_access', 'manager_units'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%s_select" on public.%I', t, t);
    execute format($p$create policy "%s_select" on public.%I for select using (
      organization_id in (select public.fn_user_org_ids())
      and (user_id = auth.uid() or public.fn_role_at_least(organization_id, 'manager')))$p$, t, t);
    execute format('drop policy if exists "%s_insert" on public.%I', t, t);
    execute format($p$create policy "%s_insert" on public.%I for insert with check (public.fn_role_at_least(organization_id, 'admin'))$p$, t, t);
    execute format('drop policy if exists "%s_update" on public.%I', t, t);
    execute format($p$create policy "%s_update" on public.%I for update using (public.fn_role_at_least(organization_id, 'admin')) with check (public.fn_role_at_least(organization_id, 'admin'))$p$, t, t);
    execute format('drop policy if exists "%s_delete" on public.%I', t, t);
    execute format($p$create policy "%s_delete" on public.%I for delete using (public.fn_role_at_least(organization_id, 'admin'))$p$, t, t);
    -- Sessão de suporte somente-leitura: as 3 restritivas, como as demais tabelas que nascem depois do laço do baseline.
    execute format('drop policy if exists support_write_insert on public.%I', t);
    execute format('create policy support_write_insert on public.%I as restrictive for insert to authenticated with check (public.fn_support_write_allowed(organization_id))', t);
    execute format('drop policy if exists support_write_update on public.%I', t);
    execute format('create policy support_write_update on public.%I as restrictive for update to authenticated using (public.fn_support_write_allowed(organization_id)) with check (public.fn_support_write_allowed(organization_id))', t);
    execute format('drop policy if exists support_write_delete on public.%I', t);
    execute format('create policy support_write_delete on public.%I as restrictive for delete to authenticated using (public.fn_support_write_allowed(organization_id))', t);
  end loop;
end $rls$;

-- Troca atômica da lista de acesso (revisão do #271): o insert dos que entram e o delete dos que saem na MESMA transação.
-- Antes a rota fazia as duas escritas em chamadas separadas: se o delete falhasse depois do insert, ficava metade da lista.
-- SECURITY INVOKER de propósito: as policies de `user_pipeline_access` e `manager_units` (só `admin` escreve, suporte
-- somente-leitura) continuam valendo, e o `auth.uid()` é o de quem chamou. `p_modo` escolhe o par (tabela, lado fixo,
-- lado da lista) numa lista FECHADA; nenhum nome de coluna vem do cliente.
create or replace function public.fn_substituir_vinculos_acesso(
  p_organization_id uuid, p_modo text, p_fixa uuid, p_ids uuid[], p_granted_by uuid
) returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $fn$
declare
  v_tabela text; v_fixa_col text; v_lista_col text;
  v_ids uuid[]; v_atuais uuid[]; v_entram uuid[]; v_saem uuid[];
begin
  select t, f, l into v_tabela, v_fixa_col, v_lista_col from (values
    ('funil_pessoas',   'user_pipeline_access', 'pipeline_id', 'user_id'),
    ('pessoa_funis',    'user_pipeline_access', 'user_id',     'pipeline_id'),
    ('gerente_unidades','manager_units',        'user_id',     'unit_id')
  ) as m(modo, t, f, l) where m.modo = p_modo;
  if v_tabela is null then
    raise exception 'modo_de_vinculo_invalido' using errcode = '22023';
  end if;

  -- duas trocas da mesma lista não se intercalam
  perform pg_advisory_xact_lock(hashtextextended(v_tabela || ':' || v_fixa_col || ':' || p_fixa::text, 0));

  select coalesce(array_agg(distinct x), '{}') into v_ids from unnest(coalesce(p_ids, '{}')) as x;
  execute format('select coalesce(array_agg(%I), ''{}'') from public.%I where organization_id = $1 and %I = $2',
                 v_lista_col, v_tabela, v_fixa_col) into v_atuais using p_organization_id, p_fixa;
  v_entram := array(select unnest(v_ids) except select unnest(v_atuais));
  v_saem   := array(select unnest(v_atuais) except select unnest(v_ids));

  if cardinality(v_entram) > 0 then
    execute format('insert into public.%I (organization_id, %I, %I, granted_by) select $1, $2, x, $3 from unnest($4) as x',
                   v_tabela, v_fixa_col, v_lista_col) using p_organization_id, p_fixa, p_granted_by, v_entram;
  end if;
  if cardinality(v_saem) > 0 then
    execute format('delete from public.%I where organization_id = $1 and %I = $2 and %I = any($3)',
                   v_tabela, v_fixa_col, v_lista_col) using p_organization_id, p_fixa, v_saem;
  end if;
  -- Q-8 (decisão do dono): o atendente que perde o funil perde de vista os negócios dele ali, e o gerente é avisado com a contagem.
  -- Um aviso por funil e por saída, só quando há negócio aberto do atendente (sem negócio, nada se perde de vista).
  -- A função é SECURITY INVOKER: quem grava o aviso é o admin da sessão, e a policy de INSERT da Central deixa só este kind.
  if p_modo in ('funil_pessoas', 'pessoa_funis') and cardinality(v_saem) > 0 then
    insert into public.agent_inbox_items (organization_id, kind, severity, title, body, ref_kind, ref_id)
    select p_organization_id, 'access_removed_with_cards', 'warn',
           'Um atendente perdeu o acesso a um funil em que tinha negócios abertos',
           format('%s negócio(s) em aberto de um atendente deixaram de aparecer para ele no funil «%s». Reatribua os negócios ou devolva o acesso.', c.n, f.name),
           'pipeline', f.id
      from (select case when p_modo = 'funil_pessoas' then p_fixa else s end as pid,
                   case when p_modo = 'funil_pessoas' then s else p_fixa end as uid
              from unnest(v_saem) as s) x
      join public.crm_pipelines f on f.id = x.pid and f.organization_id = p_organization_id
      cross join lateral (select count(*) as n from public.crm_leads l
                           where l.organization_id = p_organization_id and l.pipeline_id = x.pid
                             and l.owner_user_id = x.uid and l.status = 'open') c
     where c.n > 0;
  end if;
  return jsonb_build_object('ids', to_jsonb(v_ids), 'added', to_jsonb(v_entram), 'removed', to_jsonb(v_saem));
end
$fn$;
revoke execute on function public.fn_substituir_vinculos_acesso(uuid, text, uuid, uuid[], uuid) from public, anon;
grant execute on function public.fn_substituir_vinculos_acesso(uuid, text, uuid, uuid[], uuid) to authenticated, service_role;

-- ---- Q-8: aviso `access_removed_with_cards` (kind novo na constraint única + os avisos de funil só para manager+) ----
alter table public.agent_inbox_items
  drop constraint if exists agent_inbox_items_kind_check;

alter table public.agent_inbox_items
  add constraint agent_inbox_items_kind_check check (kind in (
    'appointment_outcome_required',
    'appointment_recovery_review',
    'qr_rescan',
    'routing_unassigned',
    'job_dead',
    'event_dead',
    'budget_exceeded',
    'handoff',
    'promotion_review',
    'judge_unaligned',
    'followup_dead',
    'snooze_expired',
    'next_action_ambiguous',
    'risk_backlog_seeded',
    'reactivation_expired',
    'capabilities_missing',
    'message_send_stuck',
    'midia_nao_lida',
    'channel_template_review',
    'channel_number_alert',
    'promise_unfulfilled',
    'contact_proposal_expired',
    'budget_warning',
    'conhecimento_nao_indexado',
    'company_data_review',
    'access_removed_with_cards',
    'other'
  ));

drop policy if exists conversa_visivel_agent_inbox_items on public.agent_inbox_items;
drop policy if exists conversa_visivel_agent_inbox_items_select on public.agent_inbox_items;
create policy conversa_visivel_agent_inbox_items_select on public.agent_inbox_items as restrictive for select to authenticated
  using (case
    when agent_inbox_items.ref_kind = 'appointment' then
      exists (select 1 from public.calendar_appointments a where a.id = agent_inbox_items.ref_id and a.organization_id = agent_inbox_items.organization_id)
      or public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    when agent_inbox_items.conversation_id is not null then
      exists (select 1 from public.conversations c where c.id = agent_inbox_items.conversation_id and c.organization_id = agent_inbox_items.organization_id)
    when agent_inbox_items.kind in ('routing_unassigned','capabilities_missing','message_send_stuck','snooze_expired','promise_unfulfilled','handoff','access_removed_with_cards')
      or agent_inbox_items.ref_kind = 'conversation' then
      public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    else true
  end);
drop policy if exists conversa_visivel_agent_inbox_items_update on public.agent_inbox_items;
create policy conversa_visivel_agent_inbox_items_update on public.agent_inbox_items as restrictive for update to authenticated
  using (case
    when agent_inbox_items.ref_kind = 'appointment' then
      exists (select 1 from public.calendar_appointments a where a.id = agent_inbox_items.ref_id and a.organization_id = agent_inbox_items.organization_id)
      or public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    when agent_inbox_items.conversation_id is not null then
      exists (select 1 from public.conversations c where c.id = agent_inbox_items.conversation_id and c.organization_id = agent_inbox_items.organization_id)
    when agent_inbox_items.kind in ('routing_unassigned','capabilities_missing','message_send_stuck','snooze_expired','promise_unfulfilled','handoff','access_removed_with_cards')
      or agent_inbox_items.ref_kind = 'conversation' then
      public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    else true
  end)
  with check (case
    when agent_inbox_items.ref_kind = 'appointment' then
      exists (select 1 from public.calendar_appointments a where a.id = agent_inbox_items.ref_id and a.organization_id = agent_inbox_items.organization_id)
      or public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    when agent_inbox_items.conversation_id is not null then
      exists (select 1 from public.conversations c where c.id = agent_inbox_items.conversation_id and c.organization_id = agent_inbox_items.organization_id)
    when agent_inbox_items.kind in ('routing_unassigned','capabilities_missing','message_send_stuck','snooze_expired','promise_unfulfilled','handoff','access_removed_with_cards')
      or agent_inbox_items.ref_kind = 'conversation' then
      public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    else true
  end);
drop policy if exists conversa_visivel_agent_inbox_items_delete on public.agent_inbox_items;
create policy conversa_visivel_agent_inbox_items_delete on public.agent_inbox_items as restrictive for delete to authenticated
  using (case
    when agent_inbox_items.ref_kind = 'appointment' then
      exists (select 1 from public.calendar_appointments a where a.id = agent_inbox_items.ref_id and a.organization_id = agent_inbox_items.organization_id)
      or public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    when agent_inbox_items.conversation_id is not null then
      exists (select 1 from public.conversations c where c.id = agent_inbox_items.conversation_id and c.organization_id = agent_inbox_items.organization_id)
    when agent_inbox_items.kind in ('routing_unassigned','capabilities_missing','message_send_stuck','snooze_expired','promise_unfulfilled','handoff','access_removed_with_cards')
      or agent_inbox_items.ref_kind = 'conversation' then
      public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    else true
  end);

-- A Central deixa a sessão gravar só `next_action_ambiguous`; o admin que tira o acesso grava também o aviso do Q-8.
drop policy if exists "agent_inbox_items_insert_agent" on public.agent_inbox_items;
create policy "agent_inbox_items_insert_agent" on public.agent_inbox_items
  as restrictive for insert to authenticated
  with check (
    (public.fn_role_at_least(organization_id, 'agent') and kind = 'next_action_ambiguous')
    or (public.fn_role_at_least(organization_id, 'admin') and kind = 'access_removed_with_cards')
  );
