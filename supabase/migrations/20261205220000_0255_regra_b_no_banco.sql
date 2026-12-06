-- PRD-01 / #67, T4b (RF-12): regra B também no banco. Com sessão de usuário, abaixo de manager, não se atribui conversa
-- com departamento a quem é de fora dele. Spec: 02-design.md §3.1; SQL aprovado pelo dono em 2026-12-05. Idempotente.
create or replace function public.fn_guard_assignee_department() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or new.assigned_to_user_id is null or new.department_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.assigned_to_user_id is not distinct from old.assigned_to_user_id then return new; end if;
  if public.fn_is_platform_admin() or public.fn_role_at_least(new.organization_id, 'manager') then return new; end if;
  if not coalesce((select o.settings #> '{department_isolation,enabled}' = 'true'::jsonb
                     from public.organizations o where o.id = new.organization_id), false) then return new; end if;
  -- destino manager ou admin já enxerga tudo
  if coalesce(public.fn_member_role_in_org(new.assigned_to_user_id, new.organization_id), 'none') in ('manager','admin')
     then return new; end if;
  if exists (select 1 from public.department_members m where m.organization_id = new.organization_id
               and m.department_id = new.department_id and m.user_id = new.assigned_to_user_id) then return new; end if;
  raise exception 'assignee_outside_department' using errcode = '42501';
end $$;
revoke all on function public.fn_guard_assignee_department() from public, anon, authenticated;
drop trigger if exists conversations_guard_assignee_department on public.conversations;
create trigger conversations_guard_assignee_department
  before insert or update of assigned_to_user_id on public.conversations
  for each row execute function public.fn_guard_assignee_department();
