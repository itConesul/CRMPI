-- 0287: tarefa e agenda seguem o departamento. Idêntico aos dois blocos do apêndice do baseline.sql.
-- ---- Tarefa e agenda seguem o departamento: as FUNÇÕES (migration 0287) ----
-- Decisão do dono (2026-12-26): contatos ficam de todos os departamentos; tarefas e agenda seguem o departamento.
-- Vale com o isolamento por departamento LIGADO e o acesso por unidade DESLIGADO, para atendente e leitor:
--  · tarefa de NEGÓCIO: quem vê o negócio (a regra do funil da 0286);
--  · tarefa sem negócio (solta ou só de contato) e compromisso sem conversa: quem divide departamento com quem criou ou recebeu;
--  · quem criou e quem recebeu veem sempre. Gerente e admin veem a unidade de negócio inteira.
-- Isolamento desligado, ou acesso por unidade ligado: nada muda.
create or replace function private_acesso.fn_colega_de_departamento(p_org uuid, p_uid uuid, p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.department_members eu
      join public.department_members outro
        on outro.organization_id = eu.organization_id and outro.department_id = eu.department_id
     where eu.organization_id = p_org and eu.user_id = p_uid and outro.user_id in (p_a, p_b));
$$;
revoke all on function private_acesso.fn_colega_de_departamento(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function private_acesso.fn_colega_de_departamento(uuid, uuid, uuid, uuid) to authenticated, service_role;

create or replace function private_acesso.fn_can_view_task(
  p_org uuid, p_lead uuid, p_contact uuid, p_assigned_to uuid, p_created_by uuid, p_ctx jsonb, p_uid uuid
) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when e.papel is null then false
    -- 0287: desligado o acesso por unidade, a tarefa segue o departamento (com o isolamento ligado).
    when not e.ligado then
      not e.isolamento
      or e.papel in ('admin', 'manager')
      or coalesce(p_assigned_to = p_uid, false) or coalesce(p_created_by = p_uid, false)
      or case
           when p_lead is not null then coalesce((
             select private_acesso.fn_lead_visible_ctx(p_org, l.pipeline_id, l.owner_user_id, e.papel, e.ligado, e.modo, p_uid)
               from public.crm_leads l where l.id = p_lead and l.organization_id = p_org), false)
           else private_acesso.fn_colega_de_departamento(p_org, p_uid, p_created_by, p_assigned_to)
         end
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
  from (select c->>'papel' as papel, coalesce((c->>'ligado')::boolean, false) as ligado,
               coalesce((c->>'isolamento')::boolean, false) as isolamento, c->>'modo' as modo
          from (select p_ctx -> p_org::text as c) x) e;
$$;
revoke all on function private_acesso.fn_can_view_task(uuid, uuid, uuid, uuid, uuid, jsonb, uuid) from public, anon;
grant execute on function private_acesso.fn_can_view_task(uuid, uuid, uuid, uuid, uuid, jsonb, uuid) to authenticated, service_role;

create or replace function public.fn_task_link_visible(p_org uuid, p_lead uuid, p_contact uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.fn_is_platform_admin() then true
    -- 0287: só com o isolamento TAMBÉM desligado tudo vale. O contato segue de todos (fn_can_view_contact abre sem unidades).
    when not public.fn_unit_access_on(p_org)
         and not coalesce((select o.settings #> '{department_isolation,enabled}' = 'true'::jsonb
                             from public.organizations o where o.id = p_org), false) then true
    when p_lead is not null then coalesce((
      select public.fn_can_view_lead(l.organization_id, l.owner_user_id, l.pipeline_id)
        from public.crm_leads l where l.id = p_lead and l.organization_id = p_org), false)
    when p_contact is not null then public.fn_can_view_contact(p_org, p_contact)
    else true
  end;
$$;
revoke all on function public.fn_task_link_visible(uuid, uuid, uuid) from public, anon;
grant execute on function public.fn_task_link_visible(uuid, uuid, uuid) to authenticated, service_role;

-- ---- Tarefa e agenda seguem o departamento: as POLÍTICAS (migration 0287) ----
-- No FIM do arquivo, depois dos blocos que recriam estas políticas com a regra antiga.
-- Quem recebeu (ou criou) a tarefa precisa conseguir concluí-la mesmo sem ver o negócio dela: o vínculo já estava lá.
drop policy if exists crm_tasks_update on public.crm_tasks;
create policy crm_tasks_update on public.crm_tasks
  for update using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'agent')
        and private_acesso.fn_can_view_task(organization_id, lead_id, contact_id, assigned_to, created_by,
                                            (select public.fn_ctx_alcance()), (select auth.uid())))
  ) with check (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'agent')
        and (public.fn_task_link_visible(organization_id, lead_id, contact_id)
             or (not public.fn_unit_access_on(organization_id) and (select auth.uid()) in (assigned_to, created_by))))
  );
-- Compromisso sem conversa: quem MARCOU também o vê, senão o Comercial não conseguiria marcar horário com o Paralegal.
drop policy if exists agenda_sem_conversa_select on public.calendar_appointments;
create policy agenda_sem_conversa_select on public.calendar_appointments
  as restrictive for select to authenticated
  using (
  conversation_id is not null
  or public.fn_can_view_task(organization_id, null, null, owner_user_id,
                               case when public.fn_unit_access_on(organization_id) then null else created_by_user_id end)
);
drop policy if exists agenda_sem_conversa_insert on public.calendar_appointments;
create policy agenda_sem_conversa_insert on public.calendar_appointments
  as restrictive for insert to authenticated
  with check (
  conversation_id is not null
  or (
    public.fn_can_view_task(organization_id, null, null, owner_user_id,
                               case when public.fn_unit_access_on(organization_id) then null else created_by_user_id end)
    and public.fn_task_link_visible(organization_id, null, contact_id)
  )
);
drop policy if exists agenda_sem_conversa_update on public.calendar_appointments;
create policy agenda_sem_conversa_update on public.calendar_appointments
  as restrictive for update to authenticated
  using (
  conversation_id is not null
  or public.fn_can_view_task(organization_id, null, null, owner_user_id,
                               case when public.fn_unit_access_on(organization_id) then null else created_by_user_id end)
)
  with check (
  conversation_id is not null
  or (
    public.fn_can_view_task(organization_id, null, null, owner_user_id,
                               case when public.fn_unit_access_on(organization_id) then null else created_by_user_id end)
    and public.fn_task_link_visible(organization_id, null, contact_id)
  )
);
drop policy if exists agenda_sem_conversa_delete on public.calendar_appointments;
create policy agenda_sem_conversa_delete on public.calendar_appointments
  as restrictive for delete to authenticated
  using (
  conversation_id is not null
  or public.fn_can_view_task(organization_id, null, null, owner_user_id,
                               case when public.fn_unit_access_on(organization_id) then null else created_by_user_id end)
);
