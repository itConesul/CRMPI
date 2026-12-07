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
  return jsonb_build_object('ids', to_jsonb(v_ids), 'added', to_jsonb(v_entram), 'removed', to_jsonb(v_saem));
end
$fn$;
revoke execute on function public.fn_substituir_vinculos_acesso(uuid, text, uuid, uuid[], uuid) from public, anon;
grant execute on function public.fn_substituir_vinculos_acesso(uuid, text, uuid, uuid[], uuid) to authenticated, service_role;
