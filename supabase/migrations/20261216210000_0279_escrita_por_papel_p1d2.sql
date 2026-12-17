-- 0279 — P1d-2 do piloto: quem escreve pela sessão (docs/piloto/p1d-lista.md; decisões do dono em 2026-12-16).
--
-- Medido por GRANT E policy (policy sem GRANT não expõe nada) e por quem escreve (grep do app e dos workers, com o cliente de cada um).
--
--  * `api_audit_log` ........... nenhuma policy de escrita para `authenticated`: só o servidor audita (o cliente de sessão só entrava
--                                no fallback de `lib/audit` quando falta a service key). As policies de LEITURA não mudam.
--  * `orders` .................. INSERT e UPDATE seguem a regra de pedidos do piloto (herda o contato; sem contato, só o admin).
--  * só o SERVIDOR escreve ..... `meta_templates`, `org_memory_entries|pointers|versions`, `skill_activations`, `storage_redaction_queue`,
--                                `knowledge_searches`, `channel_session_warmup`, `nuvemshop_products`: a policy `FOR ALL` vira SELECT.
--  * a TELA edita (papel = o da rota) ... `followup_flow_pointers` e `followup_flow_versions` (rotas `manager`), `followup_enrollment_events`
--                                (INSERT; rotas `manager`).
--  * `idempotency_keys` FICOU FORA de propósito: `organizacoes-recibo-confiavel` fixa, como contrato, que o membro (inclusive leitor)
--                                insere, lê, atualiza e apaga recibo nos namespaces comuns; nenhuma rota de sessão usa isso hoje, mas é
--                                contrato escrito, e a superfície é só dedupe da própria organização.
--  * piso de papel nas já restringidas por visibilidade ... RESTRITIVAS de escrita: `agent` em `lead_notes`, `lead_state`,
--                                `lead_checkpoints`, `crm_lead_reactivations`, `contact_field_proposals`, `agent_cases`, `agent_case_events`,
--                                `demandas`, `demanda_conversas`; `manager` em `followup_enrollments`. Provado antes: nenhuma tela nem
--                                cliente de navegador escreve nelas, e toda rota de sessão que escreve exige esse papel.
--
-- As escritas continuam existindo para o servidor (`service_role` não passa por policy). Idempotente (`drop policy if exists`).

-- ---- api_audit_log ----
drop policy if exists audit_log_insert_tenant_member on public.api_audit_log;

-- ---- orders ----
drop policy if exists orders_tenant_insert on public.orders;
drop policy if exists orders_tenant_update on public.orders;
create policy orders_tenant_insert on public.orders for insert with check (
  (select public.fn_is_platform_admin())
  or ((organization_id in (select public.fn_user_org_ids())) and public.fn_can_view_order(organization_id, contact_id))
);
create policy orders_tenant_update on public.orders for update using (
  (select public.fn_is_platform_admin())
  or ((organization_id in (select public.fn_user_org_ids())) and public.fn_can_view_order(organization_id, contact_id))
) with check (
  (select public.fn_is_platform_admin())
  or ((organization_id in (select public.fn_user_org_ids())) and public.fn_can_view_order(organization_id, contact_id))
);

-- ---- só o servidor escreve: a `FOR ALL` vira SELECT ----
do $$
declare
  t text;
  pol text;
  com_plataforma text;
begin
  for t, pol, com_plataforma in
    select * from (values
      ('meta_templates',          'tenant_isolation_meta_templates_all',          ''),
      ('org_memory_entries',      'tenant_isolation_org_memory_entries_all',      ''),
      ('org_memory_pointers',     'tenant_isolation_org_memory_pointers_all',     ''),
      ('org_memory_versions',     'tenant_isolation_org_memory_versions_all',     ''),
      ('skill_activations',       'tenant_isolation_skill_activations_all',       ''),
      ('storage_redaction_queue', 'tenant_isolation_storage_redaction_queue_all', ''),
      ('knowledge_searches',      'tenant_isolation_knowledge_searches_all',      ''),
      ('channel_session_warmup',  'warmup_tenant_isolation_all',                  'x'),
      ('nuvemshop_products',      'nuvemshop_products_tenant',                    'x')
    ) v(t, pol, com_plataforma)
  loop
    execute format('drop policy if exists %I on public.%I', pol, t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using ((organization_id in (select public.fn_user_org_ids()))%s)',
      t || '_select', t, case when com_plataforma = 'x' then ' or (select public.fn_is_platform_admin())' else '' end);
  end loop;
end $$;

-- ---- a tela edita, com o papel da rota ----
drop policy if exists tenant_isolation_followup_flow_pointers_all on public.followup_flow_pointers;
drop policy if exists tenant_isolation_followup_flow_versions_all on public.followup_flow_versions;
drop policy if exists tenant_isolation_followup_enrollment_events_all on public.followup_enrollment_events;

do $$
declare
  t text;
begin
  foreach t in array array['followup_flow_pointers', 'followup_flow_versions'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_write_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_write_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_write_delete', t);
    execute format('create policy %I on public.%I for select to authenticated using (organization_id in (select public.fn_user_org_ids()))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select public.fn_is_platform_admin()) or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, ''manager'')))', t || '_write_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select public.fn_is_platform_admin()) or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, ''manager''))) with check ((select public.fn_is_platform_admin()) or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, ''manager'')))', t || '_write_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select public.fn_is_platform_admin()) or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, ''manager'')))', t || '_write_delete', t);
  end loop;
end $$;

drop policy if exists followup_enrollment_events_select on public.followup_enrollment_events;
drop policy if exists followup_enrollment_events_insert on public.followup_enrollment_events;
create policy followup_enrollment_events_select on public.followup_enrollment_events for select to authenticated
  using (organization_id in (select public.fn_user_org_ids()));
create policy followup_enrollment_events_insert on public.followup_enrollment_events for insert to authenticated
  with check ((select public.fn_is_platform_admin())
              or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'manager')));

-- ---- piso de papel na escrita das tabelas já restringidas por visibilidade (RESTRITIVAS: somam por E) ----
do $$
declare
  t text;
  papel text;
  cmd text;
begin
  for t, papel in
    select * from (values
      ('lead_notes', 'agent'), ('lead_state', 'agent'), ('lead_checkpoints', 'agent'), ('crm_lead_reactivations', 'agent'),
      ('contact_field_proposals', 'agent'), ('agent_cases', 'agent'), ('agent_case_events', 'agent'), ('demandas', 'agent'),
      ('demanda_conversas', 'agent'), ('followup_enrollments', 'manager')
    ) v(t, papel)
  loop
    foreach cmd in array array['insert', 'update', 'delete'] loop
      execute format('drop policy if exists %I on public.%I', t || '_piso_de_papel_' || cmd, t);
    end loop;
    execute format('create policy %I on public.%I as restrictive for insert to authenticated with check ((select public.fn_is_platform_admin()) or public.fn_role_at_least(organization_id, %L))', t || '_piso_de_papel_insert', t, papel);
    execute format('create policy %I on public.%I as restrictive for update to authenticated using ((select public.fn_is_platform_admin()) or public.fn_role_at_least(organization_id, %L)) with check ((select public.fn_is_platform_admin()) or public.fn_role_at_least(organization_id, %L))', t || '_piso_de_papel_update', t, papel, papel);
    execute format('create policy %I on public.%I as restrictive for delete to authenticated using ((select public.fn_is_platform_admin()) or public.fn_role_at_least(organization_id, %L))', t || '_piso_de_papel_delete', t, papel);
  end loop;
end $$;

notify pgrst, 'reload schema';
