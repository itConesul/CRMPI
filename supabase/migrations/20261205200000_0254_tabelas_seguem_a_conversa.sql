-- PRD-01 / #67, T4b (PR 2 de 3). As tabelas com conteúdo de conversa passam a seguir a visibilidade dela.
-- Spec: docs/specs/sdd/67-t4b-regra-de-setor-no-banco/02-design.md §4. Políticas RESTRITIVAS: somam (E) às de
-- organização e de papel que já existem, sem reescrevê-las. Vale também com o isolamento desligado (Q-1).
-- service_role não passa por RLS. Idempotente.

-- ── herdam a conversa ────────────────────────────────────────────────────────
drop policy if exists conversa_visivel_agent_cases on public.agent_cases;
drop policy if exists conversa_visivel_agent_cases_select on public.agent_cases;
create policy conversa_visivel_agent_cases_select on public.agent_cases as restrictive for select to authenticated
  using (exists (select 1 from public.conversations c where c.id = agent_cases.conversation_id and c.organization_id = agent_cases.organization_id));
drop policy if exists conversa_visivel_agent_cases_insert on public.agent_cases;
create policy conversa_visivel_agent_cases_insert on public.agent_cases as restrictive for insert to authenticated
  with check (exists (select 1 from public.conversations c where c.id = agent_cases.conversation_id and c.organization_id = agent_cases.organization_id));
drop policy if exists conversa_visivel_agent_cases_update on public.agent_cases;
create policy conversa_visivel_agent_cases_update on public.agent_cases as restrictive for update to authenticated
  using (exists (select 1 from public.conversations c where c.id = agent_cases.conversation_id and c.organization_id = agent_cases.organization_id))
  with check (exists (select 1 from public.conversations c where c.id = agent_cases.conversation_id and c.organization_id = agent_cases.organization_id));
drop policy if exists conversa_visivel_agent_cases_delete on public.agent_cases;
create policy conversa_visivel_agent_cases_delete on public.agent_cases as restrictive for delete to authenticated
  using (exists (select 1 from public.conversations c where c.id = agent_cases.conversation_id and c.organization_id = agent_cases.organization_id));

drop policy if exists conversa_visivel_agent_case_events on public.agent_case_events;
drop policy if exists conversa_visivel_agent_case_events_select on public.agent_case_events;
create policy conversa_visivel_agent_case_events_select on public.agent_case_events as restrictive for select to authenticated
  using (exists (select 1 from public.agent_cases k where k.id = agent_case_events.case_id and k.organization_id = agent_case_events.organization_id));
drop policy if exists conversa_visivel_agent_case_events_insert on public.agent_case_events;
create policy conversa_visivel_agent_case_events_insert on public.agent_case_events as restrictive for insert to authenticated
  with check (exists (select 1 from public.agent_cases k where k.id = agent_case_events.case_id and k.organization_id = agent_case_events.organization_id));
drop policy if exists conversa_visivel_agent_case_events_update on public.agent_case_events;
create policy conversa_visivel_agent_case_events_update on public.agent_case_events as restrictive for update to authenticated
  using (exists (select 1 from public.agent_cases k where k.id = agent_case_events.case_id and k.organization_id = agent_case_events.organization_id))
  with check (exists (select 1 from public.agent_cases k where k.id = agent_case_events.case_id and k.organization_id = agent_case_events.organization_id));
drop policy if exists conversa_visivel_agent_case_events_delete on public.agent_case_events;
create policy conversa_visivel_agent_case_events_delete on public.agent_case_events as restrictive for delete to authenticated
  using (exists (select 1 from public.agent_cases k where k.id = agent_case_events.case_id and k.organization_id = agent_case_events.organization_id));

-- compromisso e follow-up criados à mão (sem conversa): como hoje (Q-2)
drop policy if exists conversa_visivel_calendar_appointments on public.calendar_appointments;
drop policy if exists conversa_visivel_calendar_appointments_select on public.calendar_appointments;
create policy conversa_visivel_calendar_appointments_select on public.calendar_appointments as restrictive for select to authenticated
  using (calendar_appointments.conversation_id is null
    or exists (select 1 from public.conversations c where c.id = calendar_appointments.conversation_id and c.organization_id = calendar_appointments.organization_id));
drop policy if exists conversa_visivel_calendar_appointments_insert on public.calendar_appointments;
create policy conversa_visivel_calendar_appointments_insert on public.calendar_appointments as restrictive for insert to authenticated
  with check (calendar_appointments.conversation_id is null
    or exists (select 1 from public.conversations c where c.id = calendar_appointments.conversation_id and c.organization_id = calendar_appointments.organization_id));
drop policy if exists conversa_visivel_calendar_appointments_update on public.calendar_appointments;
create policy conversa_visivel_calendar_appointments_update on public.calendar_appointments as restrictive for update to authenticated
  using (calendar_appointments.conversation_id is null
    or exists (select 1 from public.conversations c where c.id = calendar_appointments.conversation_id and c.organization_id = calendar_appointments.organization_id))
  with check (calendar_appointments.conversation_id is null
    or exists (select 1 from public.conversations c where c.id = calendar_appointments.conversation_id and c.organization_id = calendar_appointments.organization_id));
drop policy if exists conversa_visivel_calendar_appointments_delete on public.calendar_appointments;
create policy conversa_visivel_calendar_appointments_delete on public.calendar_appointments as restrictive for delete to authenticated
  using (calendar_appointments.conversation_id is null
    or exists (select 1 from public.conversations c where c.id = calendar_appointments.conversation_id and c.organization_id = calendar_appointments.organization_id));

drop policy if exists conversa_visivel_followup_enrollments on public.followup_enrollments;
drop policy if exists conversa_visivel_followup_enrollments_select on public.followup_enrollments;
create policy conversa_visivel_followup_enrollments_select on public.followup_enrollments as restrictive for select to authenticated
  using (followup_enrollments.conversation_id is null
    or exists (select 1 from public.conversations c where c.id = followup_enrollments.conversation_id and c.organization_id = followup_enrollments.organization_id));
drop policy if exists conversa_visivel_followup_enrollments_insert on public.followup_enrollments;
create policy conversa_visivel_followup_enrollments_insert on public.followup_enrollments as restrictive for insert to authenticated
  with check (followup_enrollments.conversation_id is null
    or exists (select 1 from public.conversations c where c.id = followup_enrollments.conversation_id and c.organization_id = followup_enrollments.organization_id));
drop policy if exists conversa_visivel_followup_enrollments_update on public.followup_enrollments;
create policy conversa_visivel_followup_enrollments_update on public.followup_enrollments as restrictive for update to authenticated
  using (followup_enrollments.conversation_id is null
    or exists (select 1 from public.conversations c where c.id = followup_enrollments.conversation_id and c.organization_id = followup_enrollments.organization_id))
  with check (followup_enrollments.conversation_id is null
    or exists (select 1 from public.conversations c where c.id = followup_enrollments.conversation_id and c.organization_id = followup_enrollments.organization_id));
drop policy if exists conversa_visivel_followup_enrollments_delete on public.followup_enrollments;
create policy conversa_visivel_followup_enrollments_delete on public.followup_enrollments as restrictive for delete to authenticated
  using (followup_enrollments.conversation_id is null
    or exists (select 1 from public.conversations c where c.id = followup_enrollments.conversation_id and c.organization_id = followup_enrollments.organization_id));

-- sem conversa, só manager+ (Q-2)
drop policy if exists conversa_visivel_lead_checkpoints on public.lead_checkpoints;
drop policy if exists conversa_visivel_lead_checkpoints_select on public.lead_checkpoints;
create policy conversa_visivel_lead_checkpoints_select on public.lead_checkpoints as restrictive for select to authenticated
  using ((lead_checkpoints.conversation_id is null and (public.fn_is_platform_admin() or public.fn_role_at_least(lead_checkpoints.organization_id, 'manager')))
    or exists (select 1 from public.conversations c where c.id = lead_checkpoints.conversation_id and c.organization_id = lead_checkpoints.organization_id));
drop policy if exists conversa_visivel_lead_checkpoints_update on public.lead_checkpoints;
create policy conversa_visivel_lead_checkpoints_update on public.lead_checkpoints as restrictive for update to authenticated
  using ((lead_checkpoints.conversation_id is null and (public.fn_is_platform_admin() or public.fn_role_at_least(lead_checkpoints.organization_id, 'manager')))
    or exists (select 1 from public.conversations c where c.id = lead_checkpoints.conversation_id and c.organization_id = lead_checkpoints.organization_id))
  with check ((lead_checkpoints.conversation_id is null and (public.fn_is_platform_admin() or public.fn_role_at_least(lead_checkpoints.organization_id, 'manager')))
    or exists (select 1 from public.conversations c where c.id = lead_checkpoints.conversation_id and c.organization_id = lead_checkpoints.organization_id));
drop policy if exists conversa_visivel_lead_checkpoints_delete on public.lead_checkpoints;
create policy conversa_visivel_lead_checkpoints_delete on public.lead_checkpoints as restrictive for delete to authenticated
  using ((lead_checkpoints.conversation_id is null and (public.fn_is_platform_admin() or public.fn_role_at_least(lead_checkpoints.organization_id, 'manager')))
    or exists (select 1 from public.conversations c where c.id = lead_checkpoints.conversation_id and c.organization_id = lead_checkpoints.organization_id));

drop policy if exists conversa_visivel_ai_agent_runs on public.ai_agent_runs;
drop policy if exists conversa_visivel_ai_agent_runs_select on public.ai_agent_runs;
create policy conversa_visivel_ai_agent_runs_select on public.ai_agent_runs as restrictive for select to authenticated
  using ((ai_agent_runs.conversation_id is null and (public.fn_is_platform_admin() or public.fn_role_at_least(ai_agent_runs.organization_id, 'manager')))
    or exists (select 1 from public.conversations c where c.id = ai_agent_runs.conversation_id and c.organization_id = ai_agent_runs.organization_id));
drop policy if exists conversa_visivel_ai_agent_runs_insert on public.ai_agent_runs;
create policy conversa_visivel_ai_agent_runs_insert on public.ai_agent_runs as restrictive for insert to authenticated
  with check ((ai_agent_runs.conversation_id is null and (public.fn_is_platform_admin() or public.fn_role_at_least(ai_agent_runs.organization_id, 'manager')))
    or exists (select 1 from public.conversations c where c.id = ai_agent_runs.conversation_id and c.organization_id = ai_agent_runs.organization_id));
drop policy if exists conversa_visivel_ai_agent_runs_update on public.ai_agent_runs;
create policy conversa_visivel_ai_agent_runs_update on public.ai_agent_runs as restrictive for update to authenticated
  using ((ai_agent_runs.conversation_id is null and (public.fn_is_platform_admin() or public.fn_role_at_least(ai_agent_runs.organization_id, 'manager')))
    or exists (select 1 from public.conversations c where c.id = ai_agent_runs.conversation_id and c.organization_id = ai_agent_runs.organization_id))
  with check ((ai_agent_runs.conversation_id is null and (public.fn_is_platform_admin() or public.fn_role_at_least(ai_agent_runs.organization_id, 'manager')))
    or exists (select 1 from public.conversations c where c.id = ai_agent_runs.conversation_id and c.organization_id = ai_agent_runs.organization_id));
drop policy if exists conversa_visivel_ai_agent_runs_delete on public.ai_agent_runs;
create policy conversa_visivel_ai_agent_runs_delete on public.ai_agent_runs as restrictive for delete to authenticated
  using ((ai_agent_runs.conversation_id is null and (public.fn_is_platform_admin() or public.fn_role_at_least(ai_agent_runs.organization_id, 'manager')))
    or exists (select 1 from public.conversations c where c.id = ai_agent_runs.conversation_id and c.organization_id = ai_agent_runs.organization_id));

drop policy if exists conversa_visivel_contact_field_proposals on public.contact_field_proposals;
drop policy if exists conversa_visivel_contact_field_proposals_select on public.contact_field_proposals;
create policy conversa_visivel_contact_field_proposals_select on public.contact_field_proposals as restrictive for select to authenticated
  using ((contact_field_proposals.conversation_id is null and (public.fn_is_platform_admin() or public.fn_role_at_least(contact_field_proposals.organization_id, 'manager')))
    or exists (select 1 from public.conversations c where c.id = contact_field_proposals.conversation_id and c.organization_id = contact_field_proposals.organization_id));
drop policy if exists conversa_visivel_contact_field_proposals_insert on public.contact_field_proposals;
create policy conversa_visivel_contact_field_proposals_insert on public.contact_field_proposals as restrictive for insert to authenticated
  with check ((contact_field_proposals.conversation_id is null and (public.fn_is_platform_admin() or public.fn_role_at_least(contact_field_proposals.organization_id, 'manager')))
    or exists (select 1 from public.conversations c where c.id = contact_field_proposals.conversation_id and c.organization_id = contact_field_proposals.organization_id));
drop policy if exists conversa_visivel_contact_field_proposals_update on public.contact_field_proposals;
create policy conversa_visivel_contact_field_proposals_update on public.contact_field_proposals as restrictive for update to authenticated
  using ((contact_field_proposals.conversation_id is null and (public.fn_is_platform_admin() or public.fn_role_at_least(contact_field_proposals.organization_id, 'manager')))
    or exists (select 1 from public.conversations c where c.id = contact_field_proposals.conversation_id and c.organization_id = contact_field_proposals.organization_id))
  with check ((contact_field_proposals.conversation_id is null and (public.fn_is_platform_admin() or public.fn_role_at_least(contact_field_proposals.organization_id, 'manager')))
    or exists (select 1 from public.conversations c where c.id = contact_field_proposals.conversation_id and c.organization_id = contact_field_proposals.organization_id));
drop policy if exists conversa_visivel_contact_field_proposals_delete on public.contact_field_proposals;
create policy conversa_visivel_contact_field_proposals_delete on public.contact_field_proposals as restrictive for delete to authenticated
  using ((contact_field_proposals.conversation_id is null and (public.fn_is_platform_admin() or public.fn_role_at_least(contact_field_proposals.organization_id, 'manager')))
    or exists (select 1 from public.conversations c where c.id = contact_field_proposals.conversation_id and c.organization_id = contact_field_proposals.organization_id));

-- ── Central de avisos (T3.3b, Q-1 e Q-2) ────────────────────────────────────
-- compromisso segue o compromisso; com conversa, herda; aviso de conversa sem ela, manager+; o resto é da organização.
drop policy if exists conversa_visivel_agent_inbox_items on public.agent_inbox_items;
drop policy if exists conversa_visivel_agent_inbox_items_select on public.agent_inbox_items;
create policy conversa_visivel_agent_inbox_items_select on public.agent_inbox_items as restrictive for select to authenticated
  using (case
    when agent_inbox_items.ref_kind = 'appointment' then
      exists (select 1 from public.calendar_appointments a where a.id = agent_inbox_items.ref_id and a.organization_id = agent_inbox_items.organization_id)
      or public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    when agent_inbox_items.conversation_id is not null then
      exists (select 1 from public.conversations c where c.id = agent_inbox_items.conversation_id and c.organization_id = agent_inbox_items.organization_id)
    when agent_inbox_items.kind in ('routing_unassigned','capabilities_missing','message_send_stuck','snooze_expired','promise_unfulfilled','handoff')
      or agent_inbox_items.ref_kind = 'conversation' then
      public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    else true
  end);
drop policy if exists conversa_visivel_agent_inbox_items_update on public.agent_inbox_items;
create policy conversa_visivel_agent_inbox_items_update on public.agent_inbox_items as restrictive for update to authenticated
  using (case
    when agent_inbox_items.ref_kind = 'appointment' then
      exists (select 1 from public.calendar_appointments a where a.id = agent_inbox_items.ref_id and a.organization_id = agent_inbox_items.organization_id)
      or public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    when agent_inbox_items.conversation_id is not null then
      exists (select 1 from public.conversations c where c.id = agent_inbox_items.conversation_id and c.organization_id = agent_inbox_items.organization_id)
    when agent_inbox_items.kind in ('routing_unassigned','capabilities_missing','message_send_stuck','snooze_expired','promise_unfulfilled','handoff')
      or agent_inbox_items.ref_kind = 'conversation' then
      public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    else true
  end)
  with check (case
    when agent_inbox_items.ref_kind = 'appointment' then
      exists (select 1 from public.calendar_appointments a where a.id = agent_inbox_items.ref_id and a.organization_id = agent_inbox_items.organization_id)
      or public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    when agent_inbox_items.conversation_id is not null then
      exists (select 1 from public.conversations c where c.id = agent_inbox_items.conversation_id and c.organization_id = agent_inbox_items.organization_id)
    when agent_inbox_items.kind in ('routing_unassigned','capabilities_missing','message_send_stuck','snooze_expired','promise_unfulfilled','handoff')
      or agent_inbox_items.ref_kind = 'conversation' then
      public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    else true
  end);
drop policy if exists conversa_visivel_agent_inbox_items_delete on public.agent_inbox_items;
create policy conversa_visivel_agent_inbox_items_delete on public.agent_inbox_items as restrictive for delete to authenticated
  using (case
    when agent_inbox_items.ref_kind = 'appointment' then
      exists (select 1 from public.calendar_appointments a where a.id = agent_inbox_items.ref_id and a.organization_id = agent_inbox_items.organization_id)
      or public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    when agent_inbox_items.conversation_id is not null then
      exists (select 1 from public.conversations c where c.id = agent_inbox_items.conversation_id and c.organization_id = agent_inbox_items.organization_id)
    when agent_inbox_items.kind in ('routing_unassigned','capabilities_missing','message_send_stuck','snooze_expired','promise_unfulfilled','handoff')
      or agent_inbox_items.ref_kind = 'conversation' then
      public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    else true
  end);

-- ── linha do tempo (F6-2, Pergunta 5, T3.3 RF-10) ───────────────────────────
-- Avisos, linha do tempo e checkpoint NÃO restringem a inserção: são registros gravados em nome de quem age.
-- Na linha do tempo, só a LEITURA: o emissor grava pela sessão DEPOIS de transferir, quando quem transferiu pode já não ver a conversa.
-- `followup_scheduled` com `source_id` é o caminho do CRM, que segue só a regra do lead.
drop policy if exists conversa_visivel_crm_lead_activities on public.crm_lead_activities;
drop policy if exists conversa_visivel_crm_lead_activities_select on public.crm_lead_activities;
create policy conversa_visivel_crm_lead_activities_select on public.crm_lead_activities as restrictive for select to authenticated
  using (crm_lead_activities.type not in ('ai_turn','handoff_triggered','handoff_resolved','conversation_claimed','conversation_transferred','conversation_released','conversation_ai_paused','followup_scheduled')
    or (crm_lead_activities.type = 'followup_scheduled' and crm_lead_activities.source_id is not null)
    or (crm_lead_activities.conversation_id is null and (public.fn_is_platform_admin() or public.fn_role_at_least(crm_lead_activities.organization_id, 'manager')))
    or exists (select 1 from public.conversations c where c.id = crm_lead_activities.conversation_id and c.organization_id = crm_lead_activities.organization_id));

-- ── demanda: quem vê é quem enxerga TODAS as conversas ligadas (Q-3) ────────
-- definer porque a ponte só mostra à sessão as ligações visíveis: sem isto, "todas" viraria "as que vejo".
create or replace function public.fn_demanda_visivel(p_org uuid, p_demanda uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (
    select 1 from public.demanda_conversas dc
      join public.conversations c on c.id = dc.conversation_id and c.organization_id = dc.organization_id
     where dc.organization_id = p_org and dc.demanda_id = p_demanda
       and not public.fn_can_view_conversation(c.organization_id, c.assigned_to_user_id, c.department_id));
$$;
revoke all on function public.fn_demanda_visivel(uuid, uuid) from public, anon;
grant execute on function public.fn_demanda_visivel(uuid, uuid) to authenticated, service_role;
drop policy if exists conversa_visivel_demandas on public.demandas;
drop policy if exists conversa_visivel_demandas_select on public.demandas;
create policy conversa_visivel_demandas_select on public.demandas as restrictive for select to authenticated
  using (public.fn_demanda_visivel(demandas.organization_id, demandas.id));
drop policy if exists conversa_visivel_demandas_insert on public.demandas;
create policy conversa_visivel_demandas_insert on public.demandas as restrictive for insert to authenticated
  with check (public.fn_demanda_visivel(demandas.organization_id, demandas.id));
drop policy if exists conversa_visivel_demandas_update on public.demandas;
create policy conversa_visivel_demandas_update on public.demandas as restrictive for update to authenticated
  using (public.fn_demanda_visivel(demandas.organization_id, demandas.id))
  with check (public.fn_demanda_visivel(demandas.organization_id, demandas.id));
drop policy if exists conversa_visivel_demandas_delete on public.demandas;
create policy conversa_visivel_demandas_delete on public.demandas as restrictive for delete to authenticated
  using (public.fn_demanda_visivel(demandas.organization_id, demandas.id));

-- a ponte segue a conversa: fn_atrito_metrics a lê com a sessão, então o acesso fica (decisão de 2026-12-05)
drop policy if exists conversa_visivel_demanda_conversas_select on public.demanda_conversas;
create policy conversa_visivel_demanda_conversas_select on public.demanda_conversas as restrictive for select to authenticated
  using (exists (select 1 from public.conversations c where c.id = demanda_conversas.conversation_id and c.organization_id = demanda_conversas.organization_id));
drop policy if exists conversa_visivel_demanda_conversas_insert on public.demanda_conversas;
create policy conversa_visivel_demanda_conversas_insert on public.demanda_conversas as restrictive for insert to authenticated
  with check (exists (select 1 from public.conversations c where c.id = demanda_conversas.conversation_id and c.organization_id = demanda_conversas.organization_id));
drop policy if exists conversa_visivel_demanda_conversas_update on public.demanda_conversas;
create policy conversa_visivel_demanda_conversas_update on public.demanda_conversas as restrictive for update to authenticated
  using (exists (select 1 from public.conversations c where c.id = demanda_conversas.conversation_id and c.organization_id = demanda_conversas.organization_id))
  with check (exists (select 1 from public.conversations c where c.id = demanda_conversas.conversation_id and c.organization_id = demanda_conversas.organization_id));
drop policy if exists conversa_visivel_demanda_conversas_delete on public.demanda_conversas;
create policy conversa_visivel_demanda_conversas_delete on public.demanda_conversas as restrictive for delete to authenticated
  using (exists (select 1 from public.conversations c where c.id = demanda_conversas.conversation_id and c.organization_id = demanda_conversas.organization_id));

-- ── acervo vindo de conversa: só manager+ (Q-4) ─────────────────────────────
drop policy if exists conversa_visivel_ai_chunks on public.ai_chunks;
drop policy if exists conversa_visivel_ai_chunks_select on public.ai_chunks;
create policy conversa_visivel_ai_chunks_select on public.ai_chunks as restrictive for select to authenticated
  using ((public.fn_is_platform_admin() or public.fn_role_at_least(ai_chunks.organization_id, 'manager'))
    or not exists (select 1 from public.ai_knowledge_sources s
                    where s.id = ai_chunks.knowledge_source_id and s.source_type = 'conversas'));
drop policy if exists conversa_visivel_ai_chunks_insert on public.ai_chunks;
create policy conversa_visivel_ai_chunks_insert on public.ai_chunks as restrictive for insert to authenticated
  with check ((public.fn_is_platform_admin() or public.fn_role_at_least(ai_chunks.organization_id, 'manager'))
    or not exists (select 1 from public.ai_knowledge_sources s
                    where s.id = ai_chunks.knowledge_source_id and s.source_type = 'conversas'));
drop policy if exists conversa_visivel_ai_chunks_update on public.ai_chunks;
create policy conversa_visivel_ai_chunks_update on public.ai_chunks as restrictive for update to authenticated
  using ((public.fn_is_platform_admin() or public.fn_role_at_least(ai_chunks.organization_id, 'manager'))
    or not exists (select 1 from public.ai_knowledge_sources s
                    where s.id = ai_chunks.knowledge_source_id and s.source_type = 'conversas'))
  with check ((public.fn_is_platform_admin() or public.fn_role_at_least(ai_chunks.organization_id, 'manager'))
    or not exists (select 1 from public.ai_knowledge_sources s
                    where s.id = ai_chunks.knowledge_source_id and s.source_type = 'conversas'));
drop policy if exists conversa_visivel_ai_chunks_delete on public.ai_chunks;
create policy conversa_visivel_ai_chunks_delete on public.ai_chunks as restrictive for delete to authenticated
  using ((public.fn_is_platform_admin() or public.fn_role_at_least(ai_chunks.organization_id, 'manager'))
    or not exists (select 1 from public.ai_knowledge_sources s
                    where s.id = ai_chunks.knowledge_source_id and s.source_type = 'conversas'));

-- ── regra de lead (Q-5 e Q-6) ───────────────────────────────────────────────
drop policy if exists conversa_visivel_crm_lead_reactivations on public.crm_lead_reactivations;
drop policy if exists conversa_visivel_crm_lead_reactivations_select on public.crm_lead_reactivations;
create policy conversa_visivel_crm_lead_reactivations_select on public.crm_lead_reactivations as restrictive for select to authenticated
  using (exists (select 1 from public.crm_leads l where l.id = crm_lead_reactivations.lead_id and l.organization_id = crm_lead_reactivations.organization_id));
drop policy if exists conversa_visivel_crm_lead_reactivations_insert on public.crm_lead_reactivations;
create policy conversa_visivel_crm_lead_reactivations_insert on public.crm_lead_reactivations as restrictive for insert to authenticated
  with check (exists (select 1 from public.crm_leads l where l.id = crm_lead_reactivations.lead_id and l.organization_id = crm_lead_reactivations.organization_id));
drop policy if exists conversa_visivel_crm_lead_reactivations_update on public.crm_lead_reactivations;
create policy conversa_visivel_crm_lead_reactivations_update on public.crm_lead_reactivations as restrictive for update to authenticated
  using (exists (select 1 from public.crm_leads l where l.id = crm_lead_reactivations.lead_id and l.organization_id = crm_lead_reactivations.organization_id))
  with check (exists (select 1 from public.crm_leads l where l.id = crm_lead_reactivations.lead_id and l.organization_id = crm_lead_reactivations.organization_id));
drop policy if exists conversa_visivel_crm_lead_reactivations_delete on public.crm_lead_reactivations;
create policy conversa_visivel_crm_lead_reactivations_delete on public.crm_lead_reactivations as restrictive for delete to authenticated
  using (exists (select 1 from public.crm_leads l where l.id = crm_lead_reactivations.lead_id and l.organization_id = crm_lead_reactivations.organization_id));

-- nota e estado do contato: quem vê ALGUM lead dele; contato sem lead, como hoje. definer para "não há lead" não se
-- confundir com "não vejo o lead".
create or replace function public.fn_pode_ver_lead_do_contato(p_org uuid, p_contact uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.crm_leads l where l.organization_id = p_org and l.contact_id = p_contact)
      or exists (select 1 from public.crm_leads l where l.organization_id = p_org and l.contact_id = p_contact
                    and public.fn_can_view_lead(l.organization_id, l.owner_user_id));
$$;
revoke all on function public.fn_pode_ver_lead_do_contato(uuid, uuid) from public, anon;
grant execute on function public.fn_pode_ver_lead_do_contato(uuid, uuid) to authenticated, service_role;
drop policy if exists conversa_visivel_lead_notes on public.lead_notes;
drop policy if exists conversa_visivel_lead_notes_select on public.lead_notes;
create policy conversa_visivel_lead_notes_select on public.lead_notes as restrictive for select to authenticated
  using (public.fn_pode_ver_lead_do_contato(lead_notes.organization_id, lead_notes.contact_id));
drop policy if exists conversa_visivel_lead_notes_insert on public.lead_notes;
create policy conversa_visivel_lead_notes_insert on public.lead_notes as restrictive for insert to authenticated
  with check (public.fn_pode_ver_lead_do_contato(lead_notes.organization_id, lead_notes.contact_id));
drop policy if exists conversa_visivel_lead_notes_update on public.lead_notes;
create policy conversa_visivel_lead_notes_update on public.lead_notes as restrictive for update to authenticated
  using (public.fn_pode_ver_lead_do_contato(lead_notes.organization_id, lead_notes.contact_id))
  with check (public.fn_pode_ver_lead_do_contato(lead_notes.organization_id, lead_notes.contact_id));
drop policy if exists conversa_visivel_lead_notes_delete on public.lead_notes;
create policy conversa_visivel_lead_notes_delete on public.lead_notes as restrictive for delete to authenticated
  using (public.fn_pode_ver_lead_do_contato(lead_notes.organization_id, lead_notes.contact_id));

drop policy if exists conversa_visivel_lead_state on public.lead_state;
drop policy if exists conversa_visivel_lead_state_select on public.lead_state;
create policy conversa_visivel_lead_state_select on public.lead_state as restrictive for select to authenticated
  using (public.fn_pode_ver_lead_do_contato(lead_state.organization_id, lead_state.contact_id));
drop policy if exists conversa_visivel_lead_state_insert on public.lead_state;
create policy conversa_visivel_lead_state_insert on public.lead_state as restrictive for insert to authenticated
  with check (public.fn_pode_ver_lead_do_contato(lead_state.organization_id, lead_state.contact_id));
drop policy if exists conversa_visivel_lead_state_update on public.lead_state;
create policy conversa_visivel_lead_state_update on public.lead_state as restrictive for update to authenticated
  using (public.fn_pode_ver_lead_do_contato(lead_state.organization_id, lead_state.contact_id))
  with check (public.fn_pode_ver_lead_do_contato(lead_state.organization_id, lead_state.contact_id));
drop policy if exists conversa_visivel_lead_state_delete on public.lead_state;
create policy conversa_visivel_lead_state_delete on public.lead_state as restrictive for delete to authenticated
  using (public.fn_pode_ver_lead_do_contato(lead_state.organization_id, lead_state.contact_id));

-- ── horário ocupado não é conteúdo ───────────────────────────────────────────
-- O cálculo de horários livres tem de contar TODOS os compromissos do responsável, inclusive os de conversa que quem
-- marca não vê; senão oferece horário ocupado. Devolve só início, fim e situação, a quem é da organização.
create or replace function public.fn_agenda_ocupacao(p_org uuid, p_owner uuid, p_de timestamptz, p_ate timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz, status text)
language sql stable security definer set search_path = public as $$
  select a.starts_at, a.ends_at, a.status from public.calendar_appointments a
   where a.organization_id = p_org and a.owner_user_id = p_owner and a.starts_at < p_ate and a.ends_at > p_de
     and (auth.uid() is null or public.fn_is_platform_admin() or public.fn_user_role_in_org(p_org) is not null);
$$;
revoke all on function public.fn_agenda_ocupacao(uuid, uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.fn_agenda_ocupacao(uuid, uuid, timestamptz, timestamptz) to authenticated, service_role;

-- ── conflito do Google (decisão do dono, 2026-12-05) ────────────────────────
CREATE OR REPLACE FUNCTION public.fn_google_resolve(p_org uuid, p_id uuid, p_revision text, p_local_revision text, p_etag text, p_choice text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a public.calendar_appointments; contact uuid;
begin
 if auth.uid() is null or not public.fn_role_at_least(p_org,'agent') or not public.fn_support_write_allowed(p_org) then raise exception 'google_resolution_forbidden' using errcode='42501';end if;
 if not public.fn_session_mfa_proven() then raise exception 'google_mfa_required' using errcode='42501';end if;
 select contact_id into contact from public.calendar_appointments where organization_id=p_org and id=p_id;
 if contact is not null then perform public.fn_service_lock(p_org,contact);end if;
 select * into a from public.calendar_appointments where organization_id=p_org and id=p_id for update;
 if not found or a.owner_user_id is distinct from auth.uid() then raise exception 'google_resolution_forbidden' using errcode='42501';end if;
 -- T4b: quem deixou de ver a conversa do compromisso não resolve o conflito dele. Sem conversa, como antes (Q-2).
 if a.conversation_id is not null and not exists(select 1 from public.conversations c where c.id=a.conversation_id and c.organization_id=p_org
     and public.fn_can_view_conversation(c.organization_id,c.assigned_to_user_id,c.department_id)) then
  raise exception 'google_resolution_forbidden' using errcode='42501';end if;
 if a.revision::text is distinct from p_revision or a.google_local_revision::text is distinct from p_local_revision
  or a.google_etag is distinct from p_etag then raise exception 'google_stale' using errcode='40001';end if;
 if p_choice='retry' then
  if a.google_conflict is not null then raise exception 'google_conflict_requires_choice' using errcode='40001';end if;
  update public.calendar_appointments set google_next_attempt_at=now() where organization_id=p_org and id=p_id;
 else
  if p_choice not in ('google','local','preserve_remote') or a.google_conflict is null then raise exception 'google_choice_invalid' using errcode='22023';end if;
  -- O trigger reconhece somente esta forma autenticada: o corpo da comparação
  -- e as revisões não mudam, actor_id é auth.uid(), não input do browser.
  update public.calendar_appointments set google_conflict=google_conflict||jsonb_build_object('resolution',jsonb_build_object('choice',p_choice,'actor_id',auth.uid())),google_next_attempt_at=now()
   where organization_id=p_org and id=p_id;
 end if;
end;$function$;
revoke all on function public.fn_google_resolve(uuid, uuid, text, text, text, text) from public, anon;
grant execute on function public.fn_google_resolve(uuid, uuid, text, text, text, text) to authenticated;

-- ── índices (RNF-2) ─────────────────────────────────────────────────────────
create index if not exists idx_calendar_appointments_conversa on public.calendar_appointments (organization_id, conversation_id) where conversation_id is not null;
create index if not exists idx_followup_enrollments_conversa on public.followup_enrollments (organization_id, conversation_id) where conversation_id is not null;
create index if not exists idx_lead_checkpoints_conversa on public.lead_checkpoints (organization_id, conversation_id) where conversation_id is not null;
create index if not exists idx_ai_agent_runs_conversa on public.ai_agent_runs (organization_id, conversation_id) where conversation_id is not null;
create index if not exists idx_contact_field_proposals_conversa on public.contact_field_proposals (organization_id, conversation_id) where conversation_id is not null;
