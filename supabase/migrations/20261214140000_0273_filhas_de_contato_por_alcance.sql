-- ---- filhas de contato por alcance + escrita de contato por papel (migration 0273) ----
-- P1b do piloto (docs/piloto/hierarquia-e-acesso.md: D-1, D-6, D-11). Idempotente.
--
-- Três buracos, uma regra: o que é FILHO de contato/negócio herda o alcance do pai; o que é de operação é do admin.
--
--  * D-1  `crm_tasks`: a leitura era "é da organização". Passa a seguir o negócio a que a tarefa está ligada; sem negócio, o
--         contato; sem nenhum dos dois, quem a criou, quem recebeu, o gerente e o admin. Quem criou/recebeu SEMPRE vê a própria.
--         A escrita (`for all`) também passa por aqui — uma policy `for all` vale para SELECT e é somada às demais (OR), então
--         deixá-la como estava reabriria a leitura. E o vínculo gravado tem de ser VISÍVEL a quem grava (senão o atendente
--         penduraria tarefa em negócio alheio).
--  * D-6  `orders`: herda do contato (sem contato: gerente e admin). `webhook_lead_captures`: só o admin com o interruptor ligado
--         (desligado, o gerente continua lendo, como hoje). `lgpd_requests` NÃO entra: já é só do admin.
--  * D-11 `contacts`: criar e editar exigem papel >= agent NO BANCO (a API já barrava o leitor; o banco não).
--
-- Tudo da herança fica atrás de `fn_unit_access_on`: desligado (o padrão) devolve `true` e a tabela se comporta como antes.
-- A escrita de contato por papel vale com o interruptor em qualquer posição.
--
-- Funções: `security definer`, `stable`, search_path blindado (leem `crm_leads`/`contacts` sem depender da RLS de quem chama);
-- `revoke ... from public, anon` + grant (as duas origens de EXECUTE).

create or replace function public.fn_task_link_visible(p_org uuid, p_lead uuid, p_contact uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.fn_is_platform_admin() then true
    when not public.fn_unit_access_on(p_org) then true
    when p_lead is not null then exists (
      select 1 from public.crm_leads l
       where l.id = p_lead and l.organization_id = p_org
         and public.fn_can_view_lead(l.organization_id, l.owner_user_id, l.pipeline_id))
    when p_contact is not null then public.fn_can_view_contact(p_org, p_contact)
    else true
  end;
$$;
revoke all on function public.fn_task_link_visible(uuid, uuid, uuid) from public, anon;
grant execute on function public.fn_task_link_visible(uuid, uuid, uuid) to authenticated, service_role;

create or replace function public.fn_can_view_task(
  p_org uuid, p_lead uuid, p_contact uuid, p_created_by uuid, p_assigned_to uuid
) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.fn_is_platform_admin() then true
    else coalesce((
      select case
        when eu.papel is null then false
        when not public.fn_unit_access_on(p_org) then true
        when eu.papel = 'admin' then true
        when p_created_by = auth.uid() or p_assigned_to = auth.uid() then true
        when p_lead is not null or p_contact is not null then public.fn_task_link_visible(p_org, p_lead, p_contact)
        else eu.papel = 'manager'
      end
      from (select public.fn_user_role_in_org(p_org) as papel offset 0) eu
    ), false)
  end;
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
        when p_contact is null then eu.papel = 'manager'
        else public.fn_can_view_contact(p_org, p_contact)
      end
      from (select public.fn_user_role_in_org(p_org) as papel offset 0) eu
    ), false)
  end;
$$;
revoke all on function public.fn_can_view_order(uuid, uuid) from public, anon;
grant execute on function public.fn_can_view_order(uuid, uuid) to authenticated, service_role;

-- D-1: tarefas.
drop policy if exists crm_tasks_select on public.crm_tasks;
create policy crm_tasks_select on public.crm_tasks
  for select using (
    (organization_id in (select public.fn_user_org_ids())
      and public.fn_can_view_task(organization_id, lead_id, contact_id, created_by, assigned_to))
    or public.fn_is_platform_admin()
  );

drop policy if exists crm_tasks_write on public.crm_tasks;
create policy crm_tasks_write on public.crm_tasks
  using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids()))
        and public.fn_role_at_least(organization_id, 'agent')
        and public.fn_can_view_task(organization_id, lead_id, contact_id, created_by, assigned_to))
  )
  with check (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids()))
        and public.fn_role_at_least(organization_id, 'agent')
        and public.fn_task_link_visible(organization_id, lead_id, contact_id))
  );

-- D-6: pedidos herdam do contato.
drop policy if exists "orders_tenant_select" on public.orders;
create policy "orders_tenant_select" on public.orders
  for select using (
    (organization_id in (select public.fn_user_org_ids()) and public.fn_can_view_order(organization_id, contact_id))
    or public.fn_is_platform_admin()
  );

drop policy if exists "orders_tenant_write" on public.orders;
create policy "orders_tenant_write" on public.orders
  using (
    (organization_id in (select public.fn_user_org_ids()) and public.fn_can_view_order(organization_id, contact_id))
    or public.fn_is_platform_admin()
  )
  with check (
    (organization_id in (select public.fn_user_org_ids()) and public.fn_can_view_order(organization_id, contact_id))
    or public.fn_is_platform_admin()
  );

-- D-6: capturas de webhook — só o admin com o interruptor ligado; desligado, o gerente lê como antes.
drop policy if exists "webhook_lead_captures_manager_read" on public.webhook_lead_captures;
create policy "webhook_lead_captures_manager_read" on public.webhook_lead_captures
  for select using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids()))
        and (public.fn_role_at_least(organization_id, 'admin')
             or (public.fn_role_at_least(organization_id, 'manager') and not public.fn_unit_access_on(organization_id))))
  );

-- D-11: contato — criar e editar exigem papel >= agent no banco (apagar já exigia manager).
drop policy if exists "tenant_isolation_contacts_insert" on public.contacts;
create policy "tenant_isolation_contacts_insert" on public.contacts
  for insert with check (
    (organization_id in (select public.fn_user_org_ids()) and public.fn_role_at_least(organization_id, 'agent'))
    or public.fn_is_platform_admin()
  );

drop policy if exists "tenant_isolation_contacts_update" on public.contacts;
create policy "tenant_isolation_contacts_update" on public.contacts
  for update using (
    (organization_id in (select public.fn_user_org_ids())
      and public.fn_role_at_least(organization_id, 'agent')
      and public.fn_can_view_contact(organization_id, id))
    or public.fn_is_platform_admin()
  ) with check (
    (organization_id in (select public.fn_user_org_ids()) and public.fn_role_at_least(organization_id, 'agent'))
    or public.fn_is_platform_admin()
  );
