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
