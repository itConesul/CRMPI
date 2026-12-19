-- ---- P1d-3 do piloto: recibos de idempotência só do servidor; contato do participante; avisos (migration 0280) ----
-- Decisões do dono de 2026-12-17 (docs/piloto/p1d-lista.md, hierarquia-e-acesso.md D-2, D-3, D-7 e a exceção C9). Idempotente.
--
-- ## 1. `idempotency_keys` só do servidor
-- A tabela guarda em `response_body` a resposta COMPLETA da criação (negócio, contato, empresa). Com a política por organização
-- (`idempotency_tenant`), qualquer membro, inclusive um leitor de outra unidade, lia o recibo de quem criou: vazamento entre
-- unidades. Nenhuma rota de SESSÃO precisa ler ou escrever aqui sem passar por `lib/api/recibo-de-idempotencia.ts`, que usa o
-- cliente de SERVIÇO, filtra a organização do `authz` e grava `created_by` (o recibo é DE QUEM criou).
--   - `created_by` (FK para `auth.users`, `on delete set null`): linha anterior fica com NULL e nunca é reproduzida (o TTL é de 24 h).
--   - some a política `idempotency_tenant` e `anon`/`authenticated` perdem o GRANT: sem política E sem GRANT, o PostgREST não alcança.
--   - a política RESTRITIVA `idempotency_platform_creation_server_only` (0219) FICA: se alguém recolocar uma permissiva, a criação de
--     organização continua fora do alcance da sessão.
alter table public.idempotency_keys
  add column if not exists created_by uuid references auth.users(id) on delete set null;

drop policy if exists idempotency_tenant on public.idempotency_keys;

revoke all on table public.idempotency_keys from anon, authenticated;
grant all on table public.idempotency_keys to service_role;

-- Recibos de sessão são únicos por criador. Preserve a unicidade dos recibos
-- confiáveis de criação de organização, que não usam created_by.
alter table public.idempotency_keys
  drop constraint if exists idempotency_keys_organization_id_key_endpoint_key;
create unique index if not exists idempotency_keys_por_criador
  on public.idempotency_keys (organization_id, created_by, key, endpoint)
  where created_by is not null;
create unique index if not exists idempotency_keys_criacao_org_confiavel
  on public.idempotency_keys (organization_id, key, endpoint)
  where created_by is null and tenant_creation_trusted;
create unique index if not exists idempotency_keys_lgpd_sem_criador
  on public.idempotency_keys (organization_id, key, endpoint)
  where created_by is null and not tenant_creation_trusted
    and endpoint like '/api/v1/lgpd/requests/%/approve';
create unique index if not exists idempotency_keys_mcp_whatsapp
  on public.idempotency_keys (organization_id, key, endpoint)
  where endpoint = 'mcp:crm_send_whatsapp_message';


-- Agendamentos manuais seguem o responsável e o gerente da unidade dele,
-- reaproveitando a regra de alcance de um responsável sem vínculo de CRM.
drop policy if exists agenda_sem_conversa_por_unidade on public.calendar_appointments;
drop policy if exists agenda_sem_conversa_select on public.calendar_appointments;
create policy agenda_sem_conversa_select on public.calendar_appointments
  as restrictive for select to authenticated
  using (
  conversation_id is not null
  or public.fn_can_view_task(organization_id, null, null, owner_user_id, null)
);
drop policy if exists agenda_sem_conversa_insert on public.calendar_appointments;
create policy agenda_sem_conversa_insert on public.calendar_appointments
  as restrictive for insert to authenticated
  with check (
  conversation_id is not null
  or (
    public.fn_can_view_task(organization_id, null, null, owner_user_id, null)
    and public.fn_task_link_visible(organization_id, null, contact_id)
  )
);
drop policy if exists agenda_sem_conversa_update on public.calendar_appointments;
create policy agenda_sem_conversa_update on public.calendar_appointments
  as restrictive for update to authenticated
  using (
  conversation_id is not null
  or public.fn_can_view_task(organization_id, null, null, owner_user_id, null)
)
with check (
  conversation_id is not null
  or (
    public.fn_can_view_task(organization_id, null, null, owner_user_id, null)
    and public.fn_task_link_visible(organization_id, null, contact_id)
  )
);
drop policy if exists agenda_sem_conversa_delete on public.calendar_appointments;
create policy agenda_sem_conversa_delete on public.calendar_appointments
  as restrictive for delete to authenticated
  using (
  conversation_id is not null
  or public.fn_can_view_task(organization_id, null, null, owner_user_id, null)
);


-- ---- D-3: o contato do participante de um negócio visível abre (migration 0280) ----
--
-- ⚠️ ENTRA ANTES DO BLOCO DA VARREDURA anon: recria FUNÇÕES (a regra de `fn_can_view_contact` e a cópia `_ctx`).
--
-- Participante é um contato vinculado a um negócio (`crm_lead_participants`). Quem VÊ o negócio vê o participante: antes, o card
-- listava o participante e o clique nele dava "não encontrado" para quem não via nenhum outro vínculo do contato. Participante de
-- negócio que a pessoa NÃO vê continua fora do alcance — e conta como vínculo, para o contato não virar "órfão" (que o gerente vê).
-- Mudou a regra aqui, mude a cópia `private_acesso.fn_can_view_contact_ctx` (equivalência: tarefa-pedido-captura-contato-por-papel).
create or replace function public.fn_can_view_contact(p_org uuid, p_contact uuid, p_created_by uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.fn_is_platform_admin() then true
    else coalesce((
      select case
        when eu.papel is null then false
        when not public.fn_unit_access_on(p_org) then true
        when eu.papel = 'admin' then true
        when exists (select 1 from public.crm_leads l
                      where l.organization_id = p_org and l.contact_id = p_contact
                        and public.fn_can_view_lead(l.organization_id, l.owner_user_id, l.pipeline_id)) then true
        when exists (select 1 from public.crm_lead_participants pa
                       join public.crm_leads l on l.id = pa.lead_id and l.organization_id = pa.organization_id
                      where pa.organization_id = p_org and pa.contact_id = p_contact
                        and public.fn_can_view_lead(l.organization_id, l.owner_user_id, l.pipeline_id)) then true
        when exists (select 1 from public.conversations c
                      where c.organization_id = p_org and c.contact_id = p_contact
                        and public.fn_can_view_conversation(c.organization_id, c.assigned_to_user_id, c.department_id)) then true
        when not exists (select 1 from public.crm_leads l where l.organization_id = p_org and l.contact_id = p_contact)
         and not exists (select 1 from public.crm_lead_participants pa where pa.organization_id = p_org and pa.contact_id = p_contact)
         and not exists (select 1 from public.conversations c where c.organization_id = p_org and c.contact_id = p_contact)
          then eu.papel = 'manager'
               or p_created_by = auth.uid()
        else false
      end
      from (select public.fn_user_role_in_org(p_org) as papel offset 0) eu
    ), false)
  end;
$$;
revoke all on function public.fn_can_view_contact(uuid, uuid, uuid) from public, anon;
grant execute on function public.fn_can_view_contact(uuid, uuid, uuid) to authenticated, service_role;

create or replace function private_acesso.fn_can_view_contact_ctx(p_org uuid, p_contact uuid, p_ctx jsonb, p_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when e.papel is null then false
    when not e.ligado then true
    when e.papel = 'admin' then true
    when exists (select 1 from public.crm_leads l
                  where l.organization_id = p_org and l.contact_id = p_contact
                    and private_acesso.fn_lead_visible_ctx(p_org, l.pipeline_id, l.owner_user_id, e.papel, e.ligado, e.modo, p_uid)) then true
    when exists (select 1 from public.crm_lead_participants pa
                   join public.crm_leads l on l.id = pa.lead_id and l.organization_id = pa.organization_id
                  where pa.organization_id = p_org and pa.contact_id = p_contact
                    and private_acesso.fn_lead_visible_ctx(p_org, l.pipeline_id, l.owner_user_id, e.papel, e.ligado, e.modo, p_uid)) then true
    when exists (select 1 from public.conversations c
                  where c.organization_id = p_org and c.contact_id = p_contact
                    and private_acesso.fn_conv_visible_ctx(p_org, c.assigned_to_user_id, c.department_id, e.papel, e.ligado, e.isolamento, e.modo, p_uid)) then true
    when not exists (select 1 from public.crm_leads l where l.organization_id = p_org and l.contact_id = p_contact)
     and not exists (select 1 from public.crm_lead_participants pa where pa.organization_id = p_org and pa.contact_id = p_contact)
     and not exists (select 1 from public.conversations c where c.organization_id = p_org and c.contact_id = p_contact)
      then e.papel = 'manager'
           or (select k.created_by_user_id from public.contacts k where k.id = p_contact and k.organization_id = p_org) = p_uid
    else false
  end
  from (select c->>'papel' as papel, coalesce((c->>'ligado')::boolean, false) as ligado,
               coalesce((c->>'isolamento')::boolean, false) as isolamento, c->>'modo' as modo
          from (select p_ctx -> p_org::text as c) x) e;
$$;
revoke all on function private_acesso.fn_can_view_contact_ctx(uuid, uuid, jsonb, uuid) from public, anon;
grant execute on function private_acesso.fn_can_view_contact_ctx(uuid, uuid, jsonb, uuid) to authenticated, service_role;

-- ---- D-7: aviso sem conversa de origem, com o acesso por unidade ligado, é só do admin (migration 0280) ----
-- Aviso COM conversa já segue a visibilidade da conversa (o ramo `conversation_id is not null`). Os de "operação" SEM conversa
-- (roteamento, envio travado, acesso removido...) eram do gerente de QUALQUER unidade; ligado o interruptor, passam a ser só do
-- admin (decisão do dono, 2026-12-17: o simples no piloto). Desligado, segue como hoje (gerente). Sem coluna nova.
-- As policies são RESTRITIVAS e ficam no FIM do arquivo (o apêndice anterior as recria na re-aplicação).
drop policy if exists conversa_visivel_agent_inbox_items_select on public.agent_inbox_items;
create policy conversa_visivel_agent_inbox_items_select on public.agent_inbox_items as restrictive for select to authenticated
  using (case
    when agent_inbox_items.ref_kind = 'appointment' then
      exists (select 1 from public.calendar_appointments a where a.id = agent_inbox_items.ref_id and a.organization_id = agent_inbox_items.organization_id)
      or public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    when agent_inbox_items.conversation_id is not null then
      exists (select 1 from public.conversations c where c.id = agent_inbox_items.conversation_id and c.organization_id = agent_inbox_items.organization_id)
    when agent_inbox_items.kind in ('routing_unassigned','capabilities_missing','message_send_stuck','snooze_expired','promise_unfulfilled','handoff','access_removed_with_cards','handoff_without_owner')
      or agent_inbox_items.ref_kind = 'conversation' then
      public.fn_is_platform_admin()
      or public.fn_role_at_least(agent_inbox_items.organization_id, case when public.fn_unit_access_on(agent_inbox_items.organization_id) then 'admin' else 'manager' end)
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
    when agent_inbox_items.kind in ('routing_unassigned','capabilities_missing','message_send_stuck','snooze_expired','promise_unfulfilled','handoff','access_removed_with_cards','handoff_without_owner')
      or agent_inbox_items.ref_kind = 'conversation' then
      public.fn_is_platform_admin()
      or public.fn_role_at_least(agent_inbox_items.organization_id, case when public.fn_unit_access_on(agent_inbox_items.organization_id) then 'admin' else 'manager' end)
    else true
  end)
  with check (case
    when agent_inbox_items.ref_kind = 'appointment' then
      exists (select 1 from public.calendar_appointments a where a.id = agent_inbox_items.ref_id and a.organization_id = agent_inbox_items.organization_id)
      or public.fn_is_platform_admin() or public.fn_role_at_least(agent_inbox_items.organization_id, 'manager')
    when agent_inbox_items.conversation_id is not null then
      exists (select 1 from public.conversations c where c.id = agent_inbox_items.conversation_id and c.organization_id = agent_inbox_items.organization_id)
    when agent_inbox_items.kind in ('routing_unassigned','capabilities_missing','message_send_stuck','snooze_expired','promise_unfulfilled','handoff','access_removed_with_cards','handoff_without_owner')
      or agent_inbox_items.ref_kind = 'conversation' then
      public.fn_is_platform_admin()
      or public.fn_role_at_least(agent_inbox_items.organization_id, case when public.fn_unit_access_on(agent_inbox_items.organization_id) then 'admin' else 'manager' end)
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
    when agent_inbox_items.kind in ('routing_unassigned','capabilities_missing','message_send_stuck','snooze_expired','promise_unfulfilled','handoff','access_removed_with_cards','handoff_without_owner')
      or agent_inbox_items.ref_kind = 'conversation' then
      public.fn_is_platform_admin()
      or public.fn_role_at_least(agent_inbox_items.organization_id, case when public.fn_unit_access_on(agent_inbox_items.organization_id) then 'admin' else 'manager' end)
    else true
  end);
