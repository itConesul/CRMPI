-- ---- mensagens agendadas (migration 0267) ----
-- PRD-05 / #71, spec B (docs/specs/sdd/71-agendamento-de-mensagens/, 02-design.md §4). Schema aprovado pelo dono do
-- produto na #71 em 2026-12-08. Tabela NOVA e vazia: nada a corrigir antes, e nenhuma tabela existente muda.
-- O navegador só LÊ (agent+ que vê a conversa); criar, cancelar e enviar são do servidor (service_role).
-- Idempotente.

-- O PAR que a FK composta referencia (já existe pela 0238; repetido porque este bloco vem antes dele no baseline).
create unique index if not exists conversations_id_organization_id_key
  on public.conversations (id, organization_id);

create table if not exists public.scheduled_messages (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  conversation_id uuid not null,
  author_user_id  uuid references auth.users(id) on delete set null,
  body            text,
  scheduled_for   timestamptz not null,
  status          text not null default 'pending',
  outcome_reason  text,
  message_id      uuid references public.messages(id) on delete set null,
  claimed_at      timestamptz,
  finished_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- a conversa é da MESMA organização: o disparador usa service_role e não passa por RLS
  constraint scheduled_messages_conversation_fk foreign key (conversation_id, organization_id)
    references public.conversations (id, organization_id) on delete cascade,
  constraint scheduled_messages_status_check
    check (status in ('pending', 'sending', 'sent', 'failed', 'cancelled')),
  constraint scheduled_messages_body_check
    check (body is null or char_length(body) between 1 and 4096),
  -- sem texto só depois de anonimizar, e aí a pendente já foi cancelada
  constraint scheduled_messages_pending_has_body
    check (body is not null or status <> 'pending')
);

create index if not exists idx_scheduled_messages_vencidas
  on public.scheduled_messages (scheduled_for) where status in ('pending', 'sending');
create index if not exists idx_scheduled_messages_conversa
  on public.scheduled_messages (organization_id, conversation_id);

drop trigger if exists trg_scheduled_messages_updated_at on public.scheduled_messages;
create trigger trg_scheduled_messages_updated_at before update on public.scheduled_messages
  for each row execute function public.fn_set_updated_at();

alter table public.scheduled_messages enable row level security;

revoke all on table public.scheduled_messages from public, anon, authenticated;
grant select on table public.scheduled_messages to authenticated;
grant all on table public.scheduled_messages to service_role;

-- O `exists` roda sob a RLS de quem consulta: setor e unidade vêm da própria conversa.
drop policy if exists scheduled_messages_select on public.scheduled_messages;
create policy scheduled_messages_select on public.scheduled_messages
  for select to authenticated using (
    public.fn_is_platform_admin()
    or (public.fn_role_at_least(organization_id, 'agent')
        and exists (select 1 from public.conversations c
                     where c.id = scheduled_messages.conversation_id
                       and c.organization_id = scheduled_messages.organization_id))
  );

-- LGPD (RF-19): anonimizar o contato cancela as pendentes e apaga o texto de todas as agendadas dele.
create or replace function public.fn_contato_anonimizado_redige_agendadas()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  update public.scheduled_messages s
     set body = null,
         status = case when s.status = 'pending' then 'cancelled' else s.status end,
         outcome_reason = case when s.status = 'pending' then 'contact_anonymized' else s.outcome_reason end,
         finished_at = case when s.status = 'pending' then now() else s.finished_at end
    from public.conversations c
   where c.id = s.conversation_id
     and c.organization_id = s.organization_id
     and c.organization_id = new.organization_id
     and c.contact_id = new.id;
  return null;
end$$;
revoke all on function public.fn_contato_anonimizado_redige_agendadas() from public, anon, authenticated;

drop trigger if exists trg_contacts_anonimizado_redige_agendadas on public.contacts;
create trigger trg_contacts_anonimizado_redige_agendadas
  after update of is_anonymized on public.contacts
  for each row
  when (new.is_anonymized = true and coalesce(old.is_anonymized, false) = false)
  execute function public.fn_contato_anonimizado_redige_agendadas();

