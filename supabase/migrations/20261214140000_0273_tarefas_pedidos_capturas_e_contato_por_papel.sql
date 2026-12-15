-- 0273 — P1b do piloto: tarefa, pedido e captura de webhook seguem o alcance; contato só é escrito por quem tem papel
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
create or replace function public.fn_can_view_task(
  p_org uuid, p_lead uuid, p_contact uuid, p_assigned_to uuid, p_created_by uuid
) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.fn_is_platform_admin() then true
    else coalesce((
      select case
        when eu.papel is null then false
        when not public.fn_unit_access_on(p_org) then true
        when eu.papel = 'admin' then true
        when p_assigned_to = auth.uid() or p_created_by = auth.uid() then true
        when p_lead is not null then coalesce((
          select public.fn_can_view_lead(l.organization_id, l.owner_user_id, l.pipeline_id)
            from public.crm_leads l where l.id = p_lead and l.organization_id = p_org), false)
        when p_contact is not null then public.fn_can_view_contact(p_org, p_contact)
        -- sem negócio nem contato: o gerente da UNIDADE de quem criou ou de quem recebeu a tarefa (gerente de outra unidade não
        -- vê). Quem criou e quem recebeu sem unidade nenhuma: só os dois e o admin (falha para o lado seguro).
        when eu.papel = 'manager' then
          exists (select 1 from public.department_members dm
                    join public.departments d on d.id = dm.department_id and d.organization_id = p_org
                    join public.manager_units mu on mu.unit_id = d.unit_id and mu.organization_id = p_org
                                                and mu.user_id = auth.uid()
                   where dm.organization_id = p_org and dm.user_id in (p_created_by, p_assigned_to))
        else false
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

-- ---- D-1: tarefas ----
drop policy if exists crm_tasks_select on public.crm_tasks;
drop policy if exists crm_tasks_write on public.crm_tasks;
drop policy if exists crm_tasks_insert on public.crm_tasks;
drop policy if exists crm_tasks_update on public.crm_tasks;
drop policy if exists crm_tasks_delete on public.crm_tasks;

create policy crm_tasks_select on public.crm_tasks
  for select using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids()))
        and public.fn_can_view_task(organization_id, lead_id, contact_id, assigned_to, created_by))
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
        and public.fn_can_view_task(organization_id, lead_id, contact_id, assigned_to, created_by))
  ) with check (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'agent')
        and public.fn_task_link_visible(organization_id, lead_id, contact_id))
  );
create policy crm_tasks_delete on public.crm_tasks
  for delete using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'agent')
        and public.fn_can_view_task(organization_id, lead_id, contact_id, assigned_to, created_by))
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
