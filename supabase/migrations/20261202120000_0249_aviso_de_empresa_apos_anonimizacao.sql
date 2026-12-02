-- ============================================================================
-- 0249 — #171 (Q7): anonimizar um contato que tinha empresa abre um aviso na Central.
--
-- A anonimização (0247) desvincula o contato da empresa, mas os dados da empresa (nome, telefone, e-mail, observações)
-- podem ser da pessoa — por exemplo, a empresa de um profissional autônomo. Apagar a empresa sozinho seria perder
-- cadastro legítimo; deixar quieto seria deixar dado pessoal sem ninguém saber. O aviso pede a conferência a um gestor.
--
-- O gatilho pendura no mesmo estado (is_anonymized) dos de 0247, então cobre a cascata, a rota direta e o cron de
-- retenção. Um aviso aberto por empresa (índice único parcial). O texto não repete dado da pessoa. Nada na empresa
-- é apagado automaticamente. O `kind` novo entra na constraint, que é reconstruída em UM bloco só (lição do #159).
-- ============================================================================
alter table public.agent_inbox_items
  drop constraint if exists agent_inbox_items_kind_check;

alter table public.agent_inbox_items
  add constraint agent_inbox_items_kind_check check (kind in (
    'appointment_outcome_required',
    'appointment_recovery_review',
    'qr_rescan',
    'routing_unassigned',
    'job_dead',
    'event_dead',
    'budget_exceeded',
    'handoff',
    'promotion_review',
    'judge_unaligned',
    'followup_dead',
    'snooze_expired',
    'next_action_ambiguous',
    'risk_backlog_seeded',
    'reactivation_expired',
    'capabilities_missing',
    'message_send_stuck',
    'midia_nao_lida',
    'channel_template_review',
    'channel_number_alert',
    'promise_unfulfilled',
    'contact_proposal_expired',
    'budget_warning',
    'conhecimento_nao_indexado',
    'company_data_review',
    'other'
  ));

create or replace function public.fn_contato_anonimizado_avisa_empresa()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  -- AFTER, e por isso o vínculo é lido do OLD: o gatilho BEFORE (0247) já zerou o NEW.company_id.
  if old.company_id is null then
    return null;
  end if;
  -- Um aviso aberto por empresa: o índice único parcial decide, e a corrida entre duas anonimizações perde em silêncio.
  -- O texto não repete dado da pessoa.
  insert into public.agent_inbox_items (organization_id, kind, severity, title, body, ref_kind, ref_id)
  select new.organization_id, 'company_data_review', 'warn',
         'Confira os dados de uma empresa depois de uma anonimização',
         'Um contato anonimizado estava ligado a esta empresa. Um gestor deve conferir se o nome, o telefone, o e-mail, o endereço, as inscrições ou as observações dela são da pessoa.',
         'company', c.id
    from public.crm_companies c
   where c.organization_id = new.organization_id
     and c.id = old.company_id
  on conflict do nothing;
  return null;
end$$;
revoke all on function public.fn_contato_anonimizado_avisa_empresa() from public, anon, authenticated;

create unique index if not exists agent_inbox_company_review_aberto_unique
  on public.agent_inbox_items (organization_id, ref_id)
  where kind = 'company_data_review' and status in ('open', 'ack');

drop trigger if exists trg_contacts_anonimizado_avisa_empresa on public.contacts;
create trigger trg_contacts_anonimizado_avisa_empresa
  after update of is_anonymized on public.contacts
  for each row
  when (new.is_anonymized = true and coalesce(old.is_anonymized, false) = false)
  execute function public.fn_contato_anonimizado_avisa_empresa();

notify pgrst, 'reload schema';
