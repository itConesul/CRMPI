-- PRD-01 / #67, T4b (T6, RNF-2). Mesma regra da 0253, avaliando o papel e as configurações UMA vez por linha. A função
-- roda para cada conversa lida; a forma anterior chamava fn_user_role_in_org até três vezes. `offset 0` impede o
-- planejador de achatar a subconsulta e voltar a chamar. Idempotente; assinatura e permissões iguais.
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
        when eu.papel in ('manager','admin') then true
        else (
          select case
            -- viewer: com o interruptor ligado, só sem setor ou dos seus (Q10 e decisão C). Não tem o ramo do dono.
            when eu.papel = 'viewer' then
              p_department_id is null
              or not org.ligado
              or exists (select 1 from public.department_members m
                          where m.organization_id = p_org and m.department_id = p_department_id and m.user_id = auth.uid())
            when p_assigned_to_user_id = auth.uid() then true
            -- setor alheio nega, só com o interruptor ligado (só o booleano true liga).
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
revoke all on function public.fn_can_view_conversation(uuid, uuid, uuid) from public;
revoke execute on function public.fn_can_view_conversation(uuid, uuid, uuid) from anon;
grant execute on function public.fn_can_view_conversation(uuid, uuid, uuid) to authenticated, service_role;
