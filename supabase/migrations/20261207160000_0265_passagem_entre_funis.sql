-- 0265 — Passagem do negócio ganho de um funil para outro (spec 263, PR7; decisão D10)
--
-- `crm_lead_handoffs` liga o card de ORIGEM (ganho) ao card de DESTINO (novo, em outro funil). É o vínculo A↔B e também a
-- IDEMPOTÊNCIA: `unique (organization_id, rule_id, source_lead_id)` faz o mesmo ganho entregue duas vezes gerar UM card.
-- `fn_handoff_lead` faz tudo numa transação: trava o card de origem, confere que ganhou, escolhe o dono do novo card, cria o
-- card, grava o vínculo e uma atividade em cada card. Só o servidor a chama (`service_role`).
--
-- Q-11a: o contato que já tem card aberto no funil de destino GANHA OUTRO card ("cada negócio é um negócio independente").
-- Q-10: cadeia A→B→C permitida, cada salto disparado por um ganho NOVO; o banco corta a cadeia em 5 saltos
-- (`handoff_chain_too_long`). Ciclo na configuração é recusado ao salvar a regra (aplicação).
-- Escrita da tabela: só `service_role` (nenhuma policy de escrita). Leitura: quem vê o card de origem OU o de destino.

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'crm_leads_id_org_key' and conrelid = 'public.crm_leads'::regclass) then
    alter table public.crm_leads add constraint crm_leads_id_org_key unique (id, organization_id);
  end if;
end $$;

create table if not exists public.crm_lead_handoffs (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  rule_id         uuid references public.automation_rules(id) on delete set null,
  source_lead_id  uuid not null,
  target_lead_id  uuid not null,
  -- o funil de DESTINO entra na chave de idempotência (revisão do #275): a mesma regra, o mesmo ganho e outro destino é OUTRA passagem
  target_pipeline_id uuid,
  contact_id      uuid references public.contacts(id) on delete set null,
  created_at      timestamptz not null default now(),
  foreign key (source_lead_id, organization_id) references public.crm_leads (id, organization_id) on delete cascade,
  foreign key (target_lead_id, organization_id) references public.crm_leads (id, organization_id) on delete cascade,
  check (source_lead_id <> target_lead_id)
);
-- Tabela que já existia na forma anterior (chave só por regra + origem): ganha o destino, preenche, troca a chave.
alter table public.crm_lead_handoffs add column if not exists target_pipeline_id uuid;
update public.crm_lead_handoffs h set target_pipeline_id = l.pipeline_id from public.crm_leads l
 where l.id = h.target_lead_id and l.organization_id = h.organization_id and h.target_pipeline_id is null;
alter table public.crm_lead_handoffs alter column target_pipeline_id set not null;
alter table public.crm_lead_handoffs drop constraint if exists crm_lead_handoffs_organization_id_rule_id_source_lead_id_key;
create unique index if not exists uq_crm_lead_handoffs_regra_origem_destino
  on public.crm_lead_handoffs (organization_id, rule_id, source_lead_id, target_pipeline_id);
create index if not exists idx_crm_lead_handoffs_source on public.crm_lead_handoffs (organization_id, source_lead_id);
create index if not exists idx_crm_lead_handoffs_target on public.crm_lead_handoffs (organization_id, target_lead_id);

alter table public.crm_lead_handoffs enable row level security;
drop policy if exists "crm_lead_handoffs_select" on public.crm_lead_handoffs;
create policy "crm_lead_handoffs_select" on public.crm_lead_handoffs
  for select using (
    organization_id in (select public.fn_user_org_ids())
    and exists (select 1 from public.crm_leads l
                 where l.organization_id = crm_lead_handoffs.organization_id
                   and l.id in (crm_lead_handoffs.source_lead_id, crm_lead_handoffs.target_lead_id)
                   and public.fn_can_view_lead(l.organization_id, l.owner_user_id, l.pipeline_id))
  );
-- Sem policy de INSERT/UPDATE/DELETE: o RLS nega a `authenticated`; quem escreve é `service_role`, por `fn_handoff_lead`.

create or replace function public.fn_handoff_lead(
  p_org uuid, p_rule uuid, p_source uuid, p_pipeline uuid, p_stage uuid, p_owner_mode text, p_owner uuid
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_src   public.crm_leads%rowtype;
  v_exist uuid;
  v_depth int;
  v_owner uuid;
  v_target uuid;
begin
  select * into v_src from public.crm_leads where id = p_source and organization_id = p_org for update;
  if not found then raise exception 'handoff_source_not_found' using errcode = 'P0002'; end if;
  if v_src.status <> 'won' then raise exception 'handoff_source_not_won' using errcode = '22023'; end if;

  -- Idempotência: o mesmo ganho entregue de novo PARA O MESMO DESTINO devolve o card que já nasceu.
  select h.target_lead_id into v_exist from public.crm_lead_handoffs h
   where h.organization_id = p_org and h.rule_id is not distinct from p_rule and h.source_lead_id = p_source
     and h.target_pipeline_id = p_pipeline;
  if found then return jsonb_build_object('target_lead_id', v_exist, 'created', false); end if;

  if not exists (
    select 1 from public.crm_stages s join public.crm_pipelines p on p.id = s.pipeline_id and p.organization_id = s.organization_id
     where s.id = p_stage and s.pipeline_id = p_pipeline and s.organization_id = p_org
       and not s.is_archived and not s.is_won and not s.is_lost and not p.is_archived
  ) then raise exception 'handoff_target_invalid' using errcode = '22023'; end if;

  -- Cadeia A→B→C: conta os saltos que já levaram até este card. 5 é o teto.
  with recursive anc(lead_id, depth) as (
    select p_source, 0
    union all
    select h.source_lead_id, a.depth + 1 from public.crm_lead_handoffs h join anc a on h.target_lead_id = a.lead_id where a.depth < 10
  ) select max(depth) into v_depth from anc;
  if coalesce(v_depth, 0) >= 5 then raise exception 'handoff_chain_too_long' using errcode = '22023'; end if;

  v_owner := case p_owner_mode when 'same' then v_src.owner_user_id when 'fixed' then p_owner else null end;
  if p_owner_mode = 'fixed' and not exists (
    select 1 from public.user_organizations m
     where m.organization_id = p_org and m.user_id = p_owner and m.revoked_at is null and m.role in ('agent', 'manager', 'admin')
  ) then raise exception 'handoff_owner_invalid' using errcode = '22023'; end if;

  insert into public.crm_leads (organization_id, pipeline_id, stage_id, contact_id, owner_user_id, title, source, tags)
  values (p_org, p_pipeline, p_stage, v_src.contact_id, v_owner, v_src.title, 'automation', '{}'::text[])
  returning id into v_target;

  insert into public.crm_lead_handoffs (organization_id, rule_id, source_lead_id, target_lead_id, target_pipeline_id, contact_id)
  values (p_org, p_rule, p_source, v_target, p_pipeline, v_src.contact_id);

  insert into public.crm_lead_activities (organization_id, lead_id, source_module, type, payload) values
    (p_org, p_source, 'automacao.handoff', 'handoff_out', jsonb_build_object('target_lead_id', v_target, 'rule_id', p_rule)),
    (p_org, v_target, 'automacao.handoff', 'handoff_in', jsonb_build_object('source_lead_id', p_source, 'rule_id', p_rule));

  return jsonb_build_object('target_lead_id', v_target, 'created', true);
end $$;
revoke all on function public.fn_handoff_lead(uuid, uuid, uuid, uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.fn_handoff_lead(uuid, uuid, uuid, uuid, uuid, text, uuid) to service_role;
