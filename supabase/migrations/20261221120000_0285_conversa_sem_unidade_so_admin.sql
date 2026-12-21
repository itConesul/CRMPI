-- 0285: D-4. Racional no bloco abaixo, idêntico ao apêndice do baseline.sql.
-- ---- D-4: com o acesso por unidade ligado, a conversa sem unidade é só do admin (migration 0285) ----
-- Decisão do dono em 2026-12-14 (docs/piloto/hierarquia-e-acesso.md, 7.0 item 1): não existe mais "conversa sem departamento"
-- visível a todos; conversa antiga sem funil é só do admin. Antes, com o interruptor ligado, a conversa sem departamento aparecia a
-- todo gerente e, pelo modo de visibilidade, a todo atendente e leitor de QUALQUER unidade, e a de departamento sem unidade a todo
-- gerente. As duas cópias da regra ganham a mesma linha, logo depois do admin: `fn_can_view_conversation` e
-- `private_acesso.fn_conv_visible_ctx` (equivalência vigiada por tests/invariants/tarefa-pedido-captura-contato-por-papel.test.ts).
-- O espelho TypeScript (lib/visibilidade/regra.ts) muda no mesmo PR. Desligado, nada muda. Sem tabela, coluna nem grant novo
-- (as funções já existem; os revokes abaixo repetem os de origem).
create or replace function public.fn_can_view_conversation(
  p_org uuid, p_assigned_to_user_id uuid, p_department_id uuid
) returns boolean
language sql stable security definer
set search_path = public
as $$
  select case
    when public.fn_is_platform_admin() then true
    else coalesce((
      select case
        when eu.papel is null then false
        when eu.papel = 'admin' then true
        -- D-4 (0285): com o acesso por unidade ligado, conversa sem departamento ou de departamento sem unidade é só do admin.
        when public.fn_unit_access_on(p_org)
         and not exists (select 1 from public.departments d
                          where d.id = p_department_id and d.organization_id = p_org and d.unit_id is not null) then false
        -- gerente: tudo, exceto (interruptor de unidades ligado) conversa de departamento de unidade que não é dele.
        when eu.papel = 'manager' then
          not (
            p_department_id is not null
            and public.fn_unit_access_on(p_org)
            and coalesce((
              select d.unit_id is not null
                     and not exists (select 1 from public.manager_units mu
                                      where mu.organization_id = p_org and mu.unit_id = d.unit_id and mu.user_id = auth.uid())
                from public.departments d where d.id = p_department_id and d.organization_id = p_org
            ), false)
          )
        else (
          select case
            when eu.papel = 'viewer' then
              p_department_id is null
              or not org.ligado
              or exists (select 1 from public.department_members m
                          where m.organization_id = p_org and m.department_id = p_department_id and m.user_id = auth.uid())
            when p_assigned_to_user_id = auth.uid() then true
            when p_department_id is not null and org.ligado
              and not exists (select 1 from public.department_members m
                               where m.organization_id = p_org and m.department_id = p_department_id and m.user_id = auth.uid())
              then false
            when org.modo = 'all' then true
            when org.modo = 'own_and_unassigned' then p_assigned_to_user_id is null
            else false
          end
          from (
            select coalesce(max(o.settings->>'visibility_mode'), 'own_and_unassigned') as modo,
                   coalesce(bool_or(o.settings #> '{department_isolation,enabled}' = 'true'::jsonb), false) as ligado
              from public.organizations o where o.id = p_org
          ) org
        )
      end
      from (select public.fn_user_role_in_org(p_org) as papel offset 0) eu
    ), false)
  end;
$$;
revoke all on function public.fn_can_view_conversation(uuid, uuid, uuid) from public, anon;
grant execute on function public.fn_can_view_conversation(uuid, uuid, uuid) to authenticated, service_role;

create or replace function private_acesso.fn_conv_visible_ctx(
  p_org uuid, p_assigned uuid, p_dept uuid, p_papel text, p_ligado boolean, p_isolamento boolean, p_modo text, p_uid uuid
) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_papel is null then false
    when p_papel = 'admin' then true
    -- D-4 (0285): mesma linha da regra principal.
    when p_ligado
     and not exists (select 1 from public.departments d
                      where d.id = p_dept and d.organization_id = p_org and d.unit_id is not null) then false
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
