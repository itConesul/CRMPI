-- 0262 — Regra de visibilidade por unidade e por funil, atrás do interruptor (spec 263, PR4b)
--
-- Liga a regra do dono (D3 a D6) NO BANCO: gerente por unidade, atendente e viewer só nos funis que o admin liberou.
-- TUDO atrás de `organizations.settings.unit_access.enabled` (só o booleano `true` liga; ausente = desligado). Com o
-- interruptor desligado, cada função devolve exatamente o que devolvia antes: nenhuma organização muda de comportamento
-- por receber esta migration. Quem liga é o assistente de ativação (PR8), nunca esta migration nem o `update.sh`.
--
--  * `fn_unit_access_on(org)`        — o interruptor.
--  * `fn_can_view_pipeline(org,pipe)` — a regra do funil (§3.2 do design). Dado antigo falha ABERTO para o gerente:
--                                       funil sem departamento ou departamento sem unidade (Q-2, Q-3).
--  * `fn_can_view_lead(org,owner,pipe)` — sobrecarga de 3 argumentos: funil visível E a regra de hoje (dono/visibility_mode).
--                                       A de 2 argumentos PERMANECE (nenhum chamador de fora quebra) e é descartada no PR4c.
--  * `fn_can_view_conversation`      — mesma assinatura; ganha UM degrau: com o interruptor ligado, o gerente só vê a
--                                       conversa de departamento de unidade dele (ou sem departamento/sem unidade).
--
-- As políticas de `crm_pipelines` e `crm_stages` eram `FOR ALL` de gerente OR-ado ao SELECT: o gerente via tudo por ali (a
-- armadilha G4-01). Aqui o SELECT é um só e a escrita é por comando. As de `crm_leads` e filhos trocam a chamada de 2 por 3
-- argumentos; a escrita do gerente passa a exigir também o funil visível.
--
-- Funções novas: `security definer`, `stable`, search_path blindado; `revoke ... from public, anon` + grant (as duas origens).

create or replace function public.fn_unit_access_on(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select o.settings #> '{unit_access,enabled}' = 'true'::jsonb
                     from public.organizations o where o.id = p_org), false);
$$;
revoke all on function public.fn_unit_access_on(uuid) from public, anon;
grant execute on function public.fn_unit_access_on(uuid) to authenticated, service_role;

create or replace function public.fn_can_view_pipeline(p_org uuid, p_pipeline uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.fn_is_platform_admin() then true
    else coalesce((
      select case
        when eu.papel is null then false
        when not public.fn_unit_access_on(p_org) then true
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

-- Mesma regra, com o departamento da PRÓPRIA linha em vez de reler `crm_pipelines` pelo id (revisão do #272, item 1): a função
-- é `stable` e não enxerga a linha que o comando em curso acabou de inserir; então, no INSERT … RETURNING, o ramo do gerente
-- caía no `coalesce(..., false)` e a criação do funil era recusada com o interruptor ligado. Só a policy de SELECT de
-- `crm_pipelines` usa esta; as tabelas filhas seguem com a de dois argumentos (o funil já existe quando elas escrevem).
create or replace function public.fn_can_view_pipeline(p_org uuid, p_pipeline uuid, p_department uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.fn_is_platform_admin() then true
    else coalesce((
      select case
        when eu.papel is null then false
        when not public.fn_unit_access_on(p_org) then true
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

create or replace function public.fn_can_view_lead(p_org uuid, p_owner_user_id uuid, p_pipeline uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.fn_can_view_pipeline(p_org, p_pipeline) and public.fn_can_view_lead(p_org, p_owner_user_id);
$$;
revoke all on function public.fn_can_view_lead(uuid, uuid, uuid) from public, anon;
grant execute on function public.fn_can_view_lead(uuid, uuid, uuid) to authenticated, service_role;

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

-- O vínculo contato↔lead (notas e estado do lead) passa a respeitar o funil.
create or replace function public.fn_pode_ver_lead_do_contato(p_org uuid, p_contact uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.crm_leads l where l.organization_id = p_org and l.contact_id = p_contact)
      or exists (select 1 from public.crm_leads l where l.organization_id = p_org and l.contact_id = p_contact
                    and public.fn_can_view_lead(l.organization_id, l.owner_user_id, l.pipeline_id));
$$;
revoke all on function public.fn_pode_ver_lead_do_contato(uuid, uuid) from public, anon;
grant execute on function public.fn_pode_ver_lead_do_contato(uuid, uuid) to authenticated, service_role;

-- Funis e etapas: SELECT por visibilidade; escrita por comando (nunca FOR ALL, que OR-aria a leitura do gerente).
drop policy if exists "crm_pipelines_select" on public.crm_pipelines;
create policy "crm_pipelines_select" on public.crm_pipelines
  for select using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_can_view_pipeline(organization_id, id, department_id))
  );
-- Q-7 (decisão do dono): com o interruptor LIGADO só o admin escreve em funil; o gerente lê. Desligado, como antes.
drop policy if exists "crm_pipelines_manager_write" on public.crm_pipelines;
drop policy if exists "crm_pipelines_insert" on public.crm_pipelines;
drop policy if exists "crm_pipelines_update" on public.crm_pipelines;
drop policy if exists "crm_pipelines_delete" on public.crm_pipelines;
create policy "crm_pipelines_insert" on public.crm_pipelines
  for insert with check (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, case when public.fn_unit_access_on(organization_id) then 'admin' else 'manager' end))
  );
create policy "crm_pipelines_update" on public.crm_pipelines
  for update using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, case when public.fn_unit_access_on(organization_id) then 'admin' else 'manager' end)
        and public.fn_can_view_pipeline(organization_id, id))
  ) with check (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, case when public.fn_unit_access_on(organization_id) then 'admin' else 'manager' end))
  );
create policy "crm_pipelines_delete" on public.crm_pipelines
  for delete using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, case when public.fn_unit_access_on(organization_id) then 'admin' else 'manager' end)
        and public.fn_can_view_pipeline(organization_id, id))
  );

drop policy if exists "crm_stages_select" on public.crm_stages;
create policy "crm_stages_select" on public.crm_stages
  for select using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_can_view_pipeline(organization_id, pipeline_id))
  );
-- Q-7: etapa é parte do funil; com o interruptor ligado só o admin escreve (o gerente lê e segue movendo cards).
drop policy if exists "crm_stages_manager_write" on public.crm_stages;
drop policy if exists "crm_stages_insert" on public.crm_stages;
drop policy if exists "crm_stages_update" on public.crm_stages;
drop policy if exists "crm_stages_delete" on public.crm_stages;
create policy "crm_stages_insert" on public.crm_stages
  for insert with check (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, case when public.fn_unit_access_on(organization_id) then 'admin' else 'manager' end)
        and public.fn_can_view_pipeline(organization_id, pipeline_id))
  );
create policy "crm_stages_update" on public.crm_stages
  for update using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, case when public.fn_unit_access_on(organization_id) then 'admin' else 'manager' end)
        and public.fn_can_view_pipeline(organization_id, pipeline_id))
  ) with check (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, case when public.fn_unit_access_on(organization_id) then 'admin' else 'manager' end)
        and public.fn_can_view_pipeline(organization_id, pipeline_id))
  );
create policy "crm_stages_delete" on public.crm_stages
  for delete using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, case when public.fn_unit_access_on(organization_id) then 'admin' else 'manager' end)
        and public.fn_can_view_pipeline(organization_id, pipeline_id))
  );

-- Cards: a chamada de 2 argumentos vira a de 3; a escrita do gerente exige também o funil visível.
drop policy if exists "crm_leads_select" on public.crm_leads;
drop policy if exists "crm_leads_insert" on public.crm_leads;
drop policy if exists "crm_leads_update" on public.crm_leads;
drop policy if exists "crm_leads_delete" on public.crm_leads;
create policy "crm_leads_select" on public.crm_leads
  for select using (public.fn_can_view_lead(organization_id, owner_user_id, pipeline_id));
create policy "crm_leads_insert" on public.crm_leads
  for insert with check (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids()))
        and public.fn_role_at_least(organization_id, 'agent')
        and public.fn_can_view_pipeline(organization_id, pipeline_id)
        and (public.fn_role_at_least(organization_id, 'manager')
             or public.fn_can_view_lead(organization_id, owner_user_id, pipeline_id)))
  );
create policy "crm_leads_update" on public.crm_leads
  for update using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids()))
        and public.fn_role_at_least(organization_id, 'agent')
        and public.fn_can_view_pipeline(organization_id, pipeline_id)
        and (public.fn_role_at_least(organization_id, 'manager')
             or public.fn_can_view_lead(organization_id, owner_user_id, pipeline_id)))
  ) with check (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids()))
        and public.fn_role_at_least(organization_id, 'agent')
        and public.fn_can_view_pipeline(organization_id, pipeline_id)
        and (public.fn_role_at_least(organization_id, 'manager')
             or public.fn_can_view_lead(organization_id, owner_user_id, pipeline_id)))
  );
create policy "crm_leads_delete" on public.crm_leads
  for delete using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids()))
        and public.fn_role_at_least(organization_id, 'agent')
        and public.fn_can_view_pipeline(organization_id, pipeline_id)
        and (public.fn_role_at_least(organization_id, 'manager')
             or public.fn_can_view_lead(organization_id, owner_user_id, pipeline_id)))
  );

-- Filhos do card herdam a visibilidade do card (por EXISTS, a lição G4-01 da 0042).
drop policy if exists "crm_lead_activities_select" on public.crm_lead_activities;
create policy "crm_lead_activities_select" on public.crm_lead_activities
  for select using (
    exists (select 1 from public.crm_leads l
             where l.id = crm_lead_activities.lead_id
               and public.fn_can_view_lead(l.organization_id, l.owner_user_id, l.pipeline_id))
  );
drop policy if exists "crm_lead_links_select" on public.crm_lead_links;
create policy "crm_lead_links_select" on public.crm_lead_links
  for select using (
    exists (select 1 from public.crm_leads l
             where l.id = crm_lead_links.lead_id
               and public.fn_can_view_lead(l.organization_id, l.owner_user_id, l.pipeline_id))
  );

create index if not exists idx_crm_leads_org_pipeline on public.crm_leads (organization_id, pipeline_id);
