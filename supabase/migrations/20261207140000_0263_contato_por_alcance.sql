-- 0263 — Contato por alcance, atrás do interruptor (spec 263, PR5)
--
-- D7: o contato só é visto por quem vê um VÍNCULO dele (card em funil que a pessoa vê, ou conversa que ela vê), e o CPF de
-- um contato fora do alcance só responde "já existe". Tudo atrás de `settings.unit_access.enabled`: desligado (o padrão),
-- `fn_can_view_contact` devolve `true` para todo membro e a tabela se comporta como hoje.
--
--  * `fn_can_view_contact(org, contato)` — regra da §3.2 do design. Contato ÓRFÃO (sem card e sem conversa): gerente e admin
--    veem; o atendente vê o que ELE criou (`contacts.created_by_user_id`, Q-6), senão o contato recém-cadastrado "some".
--  * `fn_contact_exists_by_document(org, hash)` — devolve SÓ `exists`, sem id nem nome. É a única porta do atendente para
--    "este cliente já existe" fora do alcance. Confere a organização do chamador DENTRO do corpo.
--  * `contacts`: SELECT por `fn_can_view_contact`; UPDATE e DELETE também; INSERT segue livre ao membro (precisa cadastrar
--    cliente novo). Os filhos por `contact_id` herdam pelas políticas que já têm (card e conversa, 0254/0262).
--
-- Funções: `security definer`, `stable`, search_path blindado; `revoke ... from public, anon` + grant (as duas origens).

-- A regra recebe `created_by_user_id` da PRÓPRIA linha, em vez de relê-lo em `contacts` pelo id (revisão do #274): a função é
-- `stable` e não enxerga a linha que o comando em curso acabou de inserir, então no INSERT … RETURNING o atendente não via o
-- contato que acabava de cadastrar e a criação era recusada com o interruptor ligado. A versão de dois argumentos (UPDATE,
-- DELETE e quem consulta por id) busca o criador e delega: UMA regra só.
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
        when exists (select 1 from public.conversations c
                      where c.organization_id = p_org and c.contact_id = p_contact
                        and public.fn_can_view_conversation(c.organization_id, c.assigned_to_user_id, c.department_id)) then true
        -- sem nenhum vínculo: órfão. Tem vínculo mas nenhum visível: fora do alcance.
        when not exists (select 1 from public.crm_leads l where l.organization_id = p_org and l.contact_id = p_contact)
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

create or replace function public.fn_can_view_contact(p_org uuid, p_contact uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.fn_can_view_contact(
    p_org, p_contact,
    (select k.created_by_user_id from public.contacts k where k.id = p_contact and k.organization_id = p_org));
$$;
revoke all on function public.fn_can_view_contact(uuid, uuid) from public, anon;
grant execute on function public.fn_can_view_contact(uuid, uuid) to authenticated, service_role;

create or replace function public.fn_contact_exists_by_document(p_org uuid, p_cpf_hash text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_cpf_hash is null then false
    when public.fn_user_role_in_org(p_org) is null and not public.fn_is_platform_admin() then false
    else exists (select 1 from public.contacts c
                  where c.organization_id = p_org and c.cpf_hash = p_cpf_hash and c.is_merged_into is null)
  end;
$$;
revoke all on function public.fn_contact_exists_by_document(uuid, text) from public, anon;
grant execute on function public.fn_contact_exists_by_document(uuid, text) to authenticated, service_role;

drop policy if exists "tenant_isolation_contacts_select" on public.contacts;
create policy "tenant_isolation_contacts_select" on public.contacts
  for select using (
    (organization_id in (select public.fn_user_org_ids()) and public.fn_can_view_contact(organization_id, id, created_by_user_id))
    or public.fn_is_platform_admin()
  );

drop policy if exists "tenant_isolation_contacts_update" on public.contacts;
create policy "tenant_isolation_contacts_update" on public.contacts
  for update using (
    (organization_id in (select public.fn_user_org_ids()) and public.fn_can_view_contact(organization_id, id))
    or public.fn_is_platform_admin()
  ) with check (
    organization_id in (select public.fn_user_org_ids()) or public.fn_is_platform_admin()
  );

drop policy if exists "contacts_delete_manager" on public.contacts;
create policy "contacts_delete_manager" on public.contacts
  for delete using (
    public.fn_is_platform_admin()
    or (public.fn_role_at_least(organization_id, 'manager') and public.fn_can_view_contact(organization_id, id))
  );

-- Para os EXISTS de `fn_can_view_contact` (RNF-2). `crm_leads (organization_id, contact_id)` já existe
-- (`idx_crm_leads_org_contact`); falta o lado das conversas.
create index if not exists idx_conversations_org_contact on public.conversations (organization_id, contact_id);
