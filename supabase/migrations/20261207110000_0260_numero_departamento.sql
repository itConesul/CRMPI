-- 0260 — O número pertence a um departamento (spec 263, PR2; cumpre a #135)
--
-- `channel_sessions.department_id` (nulo = "sem departamento", como hoje) e `fn_upsert_wa_conversation`
-- passa a gravar `conversations.department_id` a partir do número, SÓ NA CRIAÇÃO da conversa.
--
-- Decisões (Q-12): conversa que já existe NÃO muda (o `do update` não toca `department_id`: mover é ato
-- explícito); número sem departamento nasce sem setor, igual a hoje; grupo (`@g.us`) segue sem setor —
-- nunca passa por esta função (a ingestão pula o CRM); conversa aberta manualmente usa a mesma função e,
-- portanto, herda o departamento do número escolhido.
--
-- A FK é composta `(department_id, organization_id)`: o departamento do número tem de ser da MESMA
-- organização dele. NO ACTION: apagar um departamento que ainda tem número falha, nunca desliga o número
-- em silêncio. Em tabela de tráfego ao vivo a FK nasce NOT VALID + VALIDATE (a coluna é nova e toda
-- nula, então a validação não varre nada relevante).
--
-- A assinatura da função não muda; grants e revokes são reafirmados (as duas origens de EXECUTE).

alter table public.channel_sessions add column if not exists department_id uuid;

do $$ begin
  if not exists (select 1 from pg_constraint
                  where conname = 'channel_sessions_department_fk'
                    and conrelid = 'public.channel_sessions'::regclass) then
    alter table public.channel_sessions add constraint channel_sessions_department_fk
      foreign key (department_id, organization_id)
      references public.departments (id, organization_id) not valid;
  end if;
end $$;
alter table public.channel_sessions validate constraint channel_sessions_department_fk;

create index if not exists idx_channel_sessions_department
  on public.channel_sessions (organization_id, department_id)
  where department_id is not null;

create or replace function public.fn_upsert_wa_conversation(
  p_org uuid, p_contact uuid, p_session uuid
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  insert into public.conversations (organization_id, contact_id, channel_session_id, channel, status, is_group,
                                    unread_count_for_assignee, metadata, department_id)
  values (p_org, p_contact, p_session, 'whatsapp', 'open', false, 0, '{}'::jsonb,
          (select cs.department_id from public.channel_sessions cs
            where cs.id = p_session and cs.organization_id = p_org))
  on conflict (organization_id, contact_id, channel_session_id) where is_group = false
  do update set updated_at = now()
  returning id into v_id;
  return v_id;
end; $$;

revoke all on function public.fn_upsert_wa_conversation(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.fn_upsert_wa_conversation(uuid, uuid, uuid) to service_role;
