-- 0286: funil segue o departamento. Racional no bloco abaixo, idêntico ao apêndice do baseline.sql.
-- ---- Funil segue o departamento: com o isolamento ligado, atendente e leitor só veem os funis do seu (migration 0286) ----
-- Regra do dono (2026-12-22): unidade de negócio (organização) → departamento → funil → número de WhatsApp. Só quem é MEMBRO do
-- departamento acessa os funis dele; gerente e admin, a unidade de negócio inteira. Antes, com o acesso por unidade desligado,
-- todo funil era de todos, e o isolamento por departamento só separava as conversas. Funil SEM departamento segue aberto (dado
-- antigo; falha aberta como a conversa sem departamento sob o isolamento). Isolamento desligado: nada muda.
-- Com o acesso por unidade LIGADO, a regra é a de antes (user_pipeline_access e unidades do gerente): não muda aqui.
-- As três cópias que decidem o funil ganham a mesma linha: `fn_can_view_pipeline` (2 e 3 argumentos) e
-- `private_acesso.fn_lead_visible_ctx`. O espelho TypeScript (lib/visibilidade/regra.ts, carregar.ts) muda no mesmo PR.
create or replace function private_acesso.fn_funil_no_setor(p_org uuid, p_pipeline uuid, p_department uuid, p_uid uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when not coalesce((select o.settings #> '{department_isolation,enabled}' = 'true'::jsonb
                         from public.organizations o where o.id = p_org), false) then true
    else coalesce((
      select d.dep is null
             or exists (select 1 from public.department_members m
                         where m.organization_id = p_org and m.department_id = d.dep and m.user_id = p_uid)
        from (select coalesce(p_department,
                              (select p.department_id from public.crm_pipelines p
                                where p.id = p_pipeline and p.organization_id = p_org)) as dep) d
    ), true)
  end;
$$;
revoke all on function private_acesso.fn_funil_no_setor(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function private_acesso.fn_funil_no_setor(uuid, uuid, uuid, uuid) to authenticated, service_role;

create or replace function public.fn_can_view_pipeline(p_org uuid, p_pipeline uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.fn_is_platform_admin() then true
    else coalesce((
      select case
        when eu.papel is null then false
        -- 0286: desligado o acesso por unidade, o funil segue o departamento (com o isolamento ligado).
        when not public.fn_unit_access_on(p_org) then
          eu.papel in ('admin', 'manager') or private_acesso.fn_funil_no_setor(p_org, p_pipeline, null, auth.uid())
        when eu.papel = 'admin' then true
        when eu.papel = 'manager' then
          coalesce((
            select d.id is null or d.unit_id is null
                   or exists (select 1 from public.manager_units mu
                               where mu.organization_id = p_org and mu.unit_id = d.unit_id and mu.user_id = auth.uid())
              from public.crm_pipelines p
              left join public.departments d on d.id = p.department_id and d.organization_id = p.organization_id
             where p.id = p_pipeline and p.organization_id = p_org
          ), false)
        else exists (select 1 from public.user_pipeline_access a
                      where a.organization_id = p_org and a.pipeline_id = p_pipeline and a.user_id = auth.uid())
      end
      from (select public.fn_user_role_in_org(p_org) as papel offset 0) eu
    ), false)
  end;
$$;
revoke all on function public.fn_can_view_pipeline(uuid, uuid) from public, anon;
grant execute on function public.fn_can_view_pipeline(uuid, uuid) to authenticated, service_role;

create or replace function public.fn_can_view_pipeline(p_org uuid, p_pipeline uuid, p_department uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.fn_is_platform_admin() then true
    else coalesce((
      select case
        when eu.papel is null then false
        -- 0286: desligado o acesso por unidade, o funil segue o departamento (com o isolamento ligado).
        when not public.fn_unit_access_on(p_org) then
          eu.papel in ('admin', 'manager') or private_acesso.fn_funil_no_setor(p_org, p_pipeline, p_department, auth.uid())
        when eu.papel = 'admin' then true
        when eu.papel = 'manager' then
          coalesce((
            select d.unit_id is null
                   or exists (select 1 from public.manager_units mu
                               where mu.organization_id = p_org and mu.unit_id = d.unit_id and mu.user_id = auth.uid())
              from public.departments d
             where d.id = p_department and d.organization_id = p_org
          ), true)
        else exists (select 1 from public.user_pipeline_access a
                      where a.organization_id = p_org and a.pipeline_id = p_pipeline and a.user_id = auth.uid())
      end
      from (select public.fn_user_role_in_org(p_org) as papel offset 0) eu
    ), false)
  end;
$$;
revoke all on function public.fn_can_view_pipeline(uuid, uuid, uuid) from public, anon;
grant execute on function public.fn_can_view_pipeline(uuid, uuid, uuid) to authenticated, service_role;

create or replace function private_acesso.fn_lead_visible_ctx(
  p_org uuid, p_pipeline uuid, p_owner uuid, p_papel text, p_ligado boolean, p_modo text, p_uid uuid
) returns boolean
language sql stable security definer set search_path = public as $$
  select case
           when p_papel is null then false
           -- 0286: mesma linha de fn_can_view_pipeline.
           when not p_ligado then
             p_papel in ('admin', 'manager') or private_acesso.fn_funil_no_setor(p_org, p_pipeline, null, p_uid)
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
