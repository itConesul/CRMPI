-- 0274 — P1b do piloto: tarefa, pedido e captura de webhook seguem o alcance; contato só é escrito por quem tem papel
-- (docs/piloto/hierarquia-e-acesso.md, divergências D-1, D-6 e D-11; decisão do dono em 2026-12-14: "sair já correto").
--
--  * D-1  `crm_tasks`: a tarefa segue o NEGÓCIO a que está ligada (`fn_can_view_lead`); a ligada só a CONTATO segue o contato
--         (`fn_can_view_contact`, que já considera negócio e conversa); a sem negócio nem contato é de quem a criou, de quem a
--         recebeu e do gerente da UNIDADE de quem criou ou de quem recebeu (gerente de outra unidade não vê). Admin vê tudo.
--         Criador e responsável veem a PRÓPRIA tarefa mesmo que o negócio esteja fora do alcance deles.
--  * D-6  `orders`: herdam a visibilidade do contato (pedido sem contato: só o admin, porque a tabela não guarda unidade, funil nem criador).
--         `webhook_lead_captures`: só o admin com o interruptor ligado (gerente de uma unidade lia as de todas).
--         `lgpd_requests` FICA FORA: já é só do admin (o inventário a listava por engano).
--  * D-11 `contacts`: criar e editar exigem papel `agent` ou mais NO BANCO (a rota já recusava o leitor; a chave de sessão
--         falando direto com o banco, não). Vale com o interruptor ligado ou desligado.
--
-- Tudo de D-1 e D-6 atrás de `settings.unit_access.enabled`: desligado (o padrão), as regras devolvem o que valia antes
-- (todo membro vê a tarefa e o pedido, o gerente lê as capturas) e a tabela se comporta como hoje.
--
-- ARMADILHA DA POLICY `FOR ALL` (a mesma da G4-01): `crm_tasks_write` e `orders_tenant_write` eram `FOR ALL`, e uma policy
-- permissiva `FOR ALL` também vale para SELECT e é OR-ada às demais: o atendente leria TUDO por ela, com a de SELECT certa.
-- Aqui a escrita é por comando, e UPDATE e DELETE só alcançam o que a pessoa vê.
--
-- Funções novas: `security definer`, `stable`, search_path blindado; `revoke ... from public, anon` + grant (as duas origens).
-- Idempotente (`create or replace`, `drop policy if exists`).

-- A regra recebe as colunas da PRÓPRIA linha (como `fn_can_view_contact` de 3 argumentos): `stable` não enxerga a linha que o
-- comando em curso acabou de inserir, e o INSERT … RETURNING precisa passar na policy de SELECT.
-- O contexto de acesso de quem chama, lido UMA vez por comando (InitPlan na policy): papel, interruptor e modo de visibilidade de cada
-- organização a que pertence. Sem isto, cada linha relia o papel (que passa por `fn_support_context`), o interruptor e o admin de
-- plataforma: medido, 0,65 ms por linha só nisso, e a lista de 500 tarefas do atendente ficava ~8x mais lenta com o interruptor ligado.
create or replace function public.fn_ctx_alcance() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(o.id::text, jsonb_build_object(
           'papel', public.fn_user_role_in_org(o.id),
           'ligado', public.fn_unit_access_on(o.id),
           'isolamento', coalesce(o.settings #> '{department_isolation,enabled}' = 'true'::jsonb, false),
           'modo', coalesce(o.settings->>'visibility_mode', 'own_and_unassigned'))), '{}'::jsonb)
    from public.organizations o
   where o.id in (select public.fn_user_org_ids());
$$;
revoke all on function public.fn_ctx_alcance() from public, anon;
grant execute on function public.fn_ctx_alcance() to authenticated, service_role;

-- As três regras abaixo repetem, COM O CONTEXTO JÁ LIDO, `fn_can_view_lead` (3 argumentos), `fn_can_view_conversation` e
-- `fn_can_view_contact`. Existem só para a lista de tarefas e a de pedidos não relerem papel e interruptor a cada linha. NÃO são uma
-- segunda fonte de verdade: `tests/invariants/tarefa-pedido-captura-contato-por-papel.test.ts` compara cada uma com a de referência
-- para todo usuário e toda linha de um cenário com duas unidades, com o interruptor ligado e desligado e com o admin entre os usuários
-- — quem mudar a regra de referência sem mudar esta reprova ali. Cada cópia trata, ela mesma, papel nulo, interruptor desligado e admin
-- (a referência também); o que NENHUMA cópia trata é o admin de PLATAFORMA (`fn_is_platform_admin()`): quem chama (a policy) o testa antes.
--
-- SCHEMA `private_acesso`, NÃO `public` (revisão do #337). Estas funções são `security definer` e recebem `p_uid`, papel e contexto de quem
-- chama: em `public` seriam RPC do PostgREST, e um usuário logado as chamaria por `/rpc/...` com papel e uid inventados (um `admin`
-- forjado devolveria `true`; um uid alheio viraria oráculo de "esse usuário tem acesso a esse funil"). O PostgREST só expõe os schemas de
-- `supabase/config.toml` (`public`, `storage`, `graphql_public`): `private_acesso` fica de fora, e as policies (que rodam com o papel de
-- quem consulta) chamam por aqui. `authenticated` precisa de USAGE no schema e EXECUTE na função; `anon` e `public` não têm nenhum.
-- O schema `private` existente guarda `app_secrets` e não pode ganhar USAGE para `authenticated`: por isso um schema próprio.
create schema if not exists private_acesso;
revoke all on schema private_acesso from public, anon;
grant usage on schema private_acesso to authenticated, service_role;

-- Cópia da regra `fn_can_view_lead(org, dono, funil)` (com `fn_can_view_pipeline` por baixo); o teste tests/invariants/tarefa-pedido-captura-contato-por-papel.test.ts garante a equivalência; mudou a regra, mude as duas.
create or replace function private_acesso.fn_lead_visible_ctx(
  p_org uuid, p_pipeline uuid, p_owner uuid, p_papel text, p_ligado boolean, p_modo text, p_uid uuid
) returns boolean
language sql stable security definer set search_path = public as $$
  select case
           when p_papel is null then false
           when not p_ligado then true
           when p_papel = 'admin' then true
           when p_papel = 'manager' then
             coalesce((select d.id is null or d.unit_id is null
                              or exists (select 1 from public.manager_units mu
                                          where mu.organization_id = p_org and mu.unit_id = d.unit_id and mu.user_id = p_uid)
                         from public.crm_pipelines cp
                         left join public.departments d on d.id = cp.department_id and d.organization_id = cp.organization_id
                        where cp.id = p_pipeline and cp.organization_id = p_org), false)
           else exists (select 1 from public.user_pipeline_access a
                         where a.organization_id = p_org and a.pipeline_id = p_pipeline and a.user_id = p_uid)
         end
         and case
           when p_papel is null then false
           when p_papel in ('viewer', 'manager', 'admin') then true
           when p_owner = p_uid then true
           when p_modo = 'all' then true
           when p_modo = 'own_and_unassigned' then p_owner is null
           else false
         end;
$$;
revoke all on function private_acesso.fn_lead_visible_ctx(uuid, uuid, uuid, text, boolean, text, uuid) from public, anon;
grant execute on function private_acesso.fn_lead_visible_ctx(uuid, uuid, uuid, text, boolean, text, uuid) to authenticated, service_role;

-- Cópia da regra `fn_can_view_conversation(org, responsável, departamento)`; o teste tests/invariants/tarefa-pedido-captura-contato-por-papel.test.ts garante a equivalência; mudou a regra, mude as duas.
create or replace function private_acesso.fn_conv_visible_ctx(
  p_org uuid, p_assigned uuid, p_dept uuid, p_papel text, p_ligado boolean, p_isolamento boolean, p_modo text, p_uid uuid
) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_papel is null then false
    when p_papel = 'admin' then true
    when p_papel = 'manager' then
      not (p_ligado and p_dept is not null
           and coalesce((select d.unit_id is not null
                                and not exists (select 1 from public.manager_units mu
                                                 where mu.organization_id = p_org and mu.unit_id = d.unit_id and mu.user_id = p_uid)
                           from public.departments d where d.id = p_dept and d.organization_id = p_org), false))
    when p_papel = 'viewer' then
      p_dept is null or not p_isolamento
      or exists (select 1 from public.department_members m
                  where m.organization_id = p_org and m.department_id = p_dept and m.user_id = p_uid)
    when p_assigned = p_uid then true
    when p_dept is not null and p_isolamento
         and not exists (select 1 from public.department_members m
                          where m.organization_id = p_org and m.department_id = p_dept and m.user_id = p_uid) then false
    when p_modo = 'all' then true
    when p_modo = 'own_and_unassigned' then p_assigned is null
    else false
  end;
$$;
revoke all on function private_acesso.fn_conv_visible_ctx(uuid, uuid, uuid, text, boolean, boolean, text, uuid) from public, anon;
grant execute on function private_acesso.fn_conv_visible_ctx(uuid, uuid, uuid, text, boolean, boolean, text, uuid) to authenticated, service_role;

-- Cópia da regra `fn_can_view_contact(org, contato)`; o teste tests/invariants/tarefa-pedido-captura-contato-por-papel.test.ts garante a equivalência; mudou a regra, mude as duas.
create or replace function private_acesso.fn_can_view_contact_ctx(p_org uuid, p_contact uuid, p_ctx jsonb, p_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when e.papel is null then false
    when not e.ligado then true
    when e.papel = 'admin' then true
    when exists (select 1 from public.crm_leads l
                  where l.organization_id = p_org and l.contact_id = p_contact
                    and private_acesso.fn_lead_visible_ctx(p_org, l.pipeline_id, l.owner_user_id, e.papel, e.ligado, e.modo, p_uid)) then true
    when exists (select 1 from public.conversations c
                  where c.organization_id = p_org and c.contact_id = p_contact
                    and private_acesso.fn_conv_visible_ctx(p_org, c.assigned_to_user_id, c.department_id, e.papel, e.ligado, e.isolamento, e.modo, p_uid)) then true
    when not exists (select 1 from public.crm_leads l where l.organization_id = p_org and l.contact_id = p_contact)
     and not exists (select 1 from public.conversations c where c.organization_id = p_org and c.contact_id = p_contact)
      then e.papel = 'manager'
           or (select k.created_by_user_id from public.contacts k where k.id = p_contact and k.organization_id = p_org) = p_uid
    else false
  end
  from (select c->>'papel' as papel, coalesce((c->>'ligado')::boolean, false) as ligado,
               coalesce((c->>'isolamento')::boolean, false) as isolamento, c->>'modo' as modo
          from (select p_ctx -> p_org::text as c) x) e;
$$;
revoke all on function private_acesso.fn_can_view_contact_ctx(uuid, uuid, jsonb, uuid) from public, anon;
grant execute on function private_acesso.fn_can_view_contact_ctx(uuid, uuid, jsonb, uuid) to authenticated, service_role;

-- A regra, com o contexto e o usuário JÁ lidos. A de 7 argumentos (aqui, no schema privado) é a que as policies usam; a de 5 (em `public`, abaixo)
-- calcula o contexto e o usuário sozinha e é a referência que o invariante compara com a policy. Mesmo resultado, e é o invariante que o prova.
-- Cópia da regra `fn_can_view_task de 5 argumentos (referência) e, por baixo dela, fn_can_view_lead e fn_can_view_contact`; o teste tests/invariants/tarefa-pedido-captura-contato-por-papel.test.ts garante a equivalência; mudou a regra, mude as duas.
create or replace function private_acesso.fn_can_view_task(
  p_org uuid, p_lead uuid, p_contact uuid, p_assigned_to uuid, p_created_by uuid, p_ctx jsonb, p_uid uuid
) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when e.papel is null then false
    when not e.ligado then true
    when e.papel = 'admin' then true
    when p_assigned_to = p_uid or p_created_by = p_uid then true
    -- Negócio: a MESMA regra de `fn_can_view_lead(org, dono, funil)`, em linha.
    when p_lead is not null then coalesce((
      select private_acesso.fn_lead_visible_ctx(p_org, l.pipeline_id, l.owner_user_id, e.papel, e.ligado, e.modo, p_uid)
        from public.crm_leads l where l.id = p_lead and l.organization_id = p_org), false)
    when p_contact is not null then private_acesso.fn_can_view_contact_ctx(p_org, p_contact, p_ctx, p_uid)
    -- sem negócio nem contato: o gerente da UNIDADE de quem criou ou de quem recebeu a tarefa (gerente de outra unidade não vê).
    -- Quem criou e quem recebeu sem unidade nenhuma: só os dois e o admin (falha para o lado seguro).
    when e.papel = 'manager' then
      exists (select 1 from public.department_members dm
                join public.departments d on d.id = dm.department_id and d.organization_id = p_org
                join public.manager_units mu on mu.unit_id = d.unit_id and mu.organization_id = p_org and mu.user_id = p_uid
               where dm.organization_id = p_org and dm.user_id in (p_created_by, p_assigned_to))
    else false
  end
  from (select c->>'papel' as papel, coalesce((c->>'ligado')::boolean, false) as ligado, c->>'modo' as modo
          from (select p_ctx -> p_org::text as c) x) e;
$$;
revoke all on function private_acesso.fn_can_view_task(uuid, uuid, uuid, uuid, uuid, jsonb, uuid) from public, anon;
grant execute on function private_acesso.fn_can_view_task(uuid, uuid, uuid, uuid, uuid, jsonb, uuid) to authenticated, service_role;

create or replace function public.fn_can_view_task(
  p_org uuid, p_lead uuid, p_contact uuid, p_assigned_to uuid, p_created_by uuid
) returns boolean
language sql stable security definer set search_path = public as $$
  select public.fn_is_platform_admin()
      or private_acesso.fn_can_view_task(p_org, p_lead, p_contact, p_assigned_to, p_created_by, public.fn_ctx_alcance(), auth.uid());
$$;
revoke all on function public.fn_can_view_task(uuid, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.fn_can_view_task(uuid, uuid, uuid, uuid, uuid) to authenticated, service_role;

create or replace function public.fn_can_view_order(p_org uuid, p_contact uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.fn_is_platform_admin() then true
    else coalesce((
      select case
        when eu.papel is null then false
        when not public.fn_unit_access_on(p_org) then true
        when eu.papel = 'admin' then true
        -- pedido SEM contato não tem unidade, funil nem criador (a tabela não guarda nenhum dos três): só o admin, que já passou
        -- acima. Gerente de qualquer unidade NÃO o vê (falha para o lado seguro); o contato resolvido passa a herdar a regra dele.
        when p_contact is null then false
        else public.fn_can_view_contact(p_org, p_contact)
      end
      from (select public.fn_user_role_in_org(p_org) as papel offset 0) eu
    ), false)
  end;
$$;
revoke all on function public.fn_can_view_order(uuid, uuid) from public, anon;
grant execute on function public.fn_can_view_order(uuid, uuid) to authenticated, service_role;

create or replace function public.fn_task_link_visible(p_org uuid, p_lead uuid, p_contact uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.fn_is_platform_admin() then true
    when not public.fn_unit_access_on(p_org) then true
    when p_lead is not null then coalesce((
      select public.fn_can_view_lead(l.organization_id, l.owner_user_id, l.pipeline_id)
        from public.crm_leads l where l.id = p_lead and l.organization_id = p_org), false)
    when p_contact is not null then public.fn_can_view_contact(p_org, p_contact)
    else true
  end;
$$;
revoke all on function public.fn_task_link_visible(uuid, uuid, uuid) from public, anon;
grant execute on function public.fn_task_link_visible(uuid, uuid, uuid) to authenticated, service_role;

-- Índices dos vínculos da tarefa (a regra lê lead_id e contact_id; o `on delete set null` das chaves estrangeiras varre contact_id,
-- created_by e assigned_to quando um contato ou usuário é apagado). Parciais: a maioria das linhas não tem o vínculo.
create index if not exists crm_tasks_contact_idx on public.crm_tasks (contact_id) where contact_id is not null;
create index if not exists crm_tasks_created_by_idx on public.crm_tasks (created_by) where created_by is not null;
create index if not exists crm_tasks_assigned_to_idx on public.crm_tasks (assigned_to) where assigned_to is not null;

-- ---- D-1: tarefas ----
drop policy if exists crm_tasks_select on public.crm_tasks;
drop policy if exists crm_tasks_write on public.crm_tasks;
drop policy if exists crm_tasks_insert on public.crm_tasks;
drop policy if exists crm_tasks_update on public.crm_tasks;
drop policy if exists crm_tasks_delete on public.crm_tasks;

create policy crm_tasks_select on public.crm_tasks
  for select using (
    (select public.fn_is_platform_admin())
    or ((organization_id in (select public.fn_user_org_ids()))
        and private_acesso.fn_can_view_task(organization_id, lead_id, contact_id, assigned_to, created_by,
                                            (select public.fn_ctx_alcance()), (select auth.uid())))
  );
-- O vínculo gravado tem de ser VISÍVEL a quem grava: sem isto o atendente penduraria tarefa em negócio de outra unidade.
create policy crm_tasks_insert on public.crm_tasks
  for insert with check (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'agent')
        and public.fn_task_link_visible(organization_id, lead_id, contact_id))
  );
create policy crm_tasks_update on public.crm_tasks
  for update using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'agent')
        and private_acesso.fn_can_view_task(organization_id, lead_id, contact_id, assigned_to, created_by,
                                            (select public.fn_ctx_alcance()), (select auth.uid())))
  ) with check (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'agent')
        and public.fn_task_link_visible(organization_id, lead_id, contact_id))
  );
create policy crm_tasks_delete on public.crm_tasks
  for delete using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'agent')
        and private_acesso.fn_can_view_task(organization_id, lead_id, contact_id, assigned_to, created_by,
                                            (select public.fn_ctx_alcance()), (select auth.uid())))
  );

-- ---- D-6: pedidos ----
drop policy if exists orders_tenant_select on public.orders;
drop policy if exists orders_tenant_write on public.orders;
drop policy if exists orders_tenant_insert on public.orders;
drop policy if exists orders_tenant_update on public.orders;
drop policy if exists orders_tenant_delete on public.orders;

create policy orders_tenant_select on public.orders
  for select using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_can_view_order(organization_id, contact_id))
  );
create policy orders_tenant_insert on public.orders
  for insert with check (public.fn_is_platform_admin() or (organization_id in (select public.fn_user_org_ids())));
create policy orders_tenant_update on public.orders
  for update using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_can_view_order(organization_id, contact_id))
  ) with check (public.fn_is_platform_admin() or (organization_id in (select public.fn_user_org_ids())));
create policy orders_tenant_delete on public.orders
  for delete using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_can_view_order(organization_id, contact_id))
  );

-- ---- D-6: capturas de webhook ----
drop policy if exists webhook_lead_captures_manager_read on public.webhook_lead_captures;
drop policy if exists webhook_lead_captures_read on public.webhook_lead_captures;
create policy webhook_lead_captures_read on public.webhook_lead_captures
  for select using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids()))
        and case when public.fn_unit_access_on(organization_id)
                 then public.fn_user_role_in_org(organization_id) = 'admin'
                 else public.fn_role_at_least(organization_id, 'manager') end)
  );

-- ---- D-11: contato só é criado e editado por quem tem papel ----
drop policy if exists "tenant_isolation_contacts_insert" on public.contacts;
create policy "tenant_isolation_contacts_insert" on public.contacts
  for insert with check (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'agent'))
  );

drop policy if exists "tenant_isolation_contacts_update" on public.contacts;
create policy "tenant_isolation_contacts_update" on public.contacts
  for update using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'agent')
        and public.fn_can_view_contact(organization_id, id))
  ) with check (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'agent'))
  );

-- As cópias com contexto moraram em `public` (RPC exposta) numa versão anterior desta migration (revisão do #337). Saem DEPOIS das
-- policies, que passaram a chamar `private_acesso`; `if exists` porque quase nenhuma instalação chegou a ter a versão antiga.
drop function if exists public.fn_lead_visible_ctx(uuid, uuid, uuid, text, text, uuid);
drop function if exists public.fn_conv_visible_ctx(uuid, uuid, uuid, text, boolean, text, uuid);
drop function if exists public.fn_can_view_contact_ctx(uuid, uuid, jsonb, uuid);
drop function if exists public.fn_can_view_task(uuid, uuid, uuid, uuid, uuid, jsonb, uuid);
