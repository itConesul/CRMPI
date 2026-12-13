
-- ---- campos do negócio: origem, campanha, área de interesse, indicação e perfil (migration 0269) ----
-- Spec docs/specs/sdd/campos-do-negocio/ (T1), aprovada pelo dono em 2026-12-13 (D1 a D8; D3 = `origin`, não `source`).
-- Só ADICIONA: nove colunas nullable em `crm_leads`, uma FK composta, checagens que linha antiga satisfaz (colunas nulas) e
-- três índices parciais. Idempotente; sem backfill de valor (nenhum dado antigo mapeia com segurança para estes campos).
-- `source` NÃO é tocado: segue sendo o canal técnico e compõe `uniq_crm_leads_org_source_external`.

-- O PAR que a FK composta do indicador referencia (o mesmo índice que a 0268 cria; `if not exists` torna a ordem irrelevante).
create unique index if not exists contacts_id_organization_id_key
  on public.contacts (id, organization_id);

alter table public.crm_leads
  add column if not exists referred_by_contact_id uuid,
  add column if not exists referred_by_text       text,
  add column if not exists origin                 text,
  add column if not exists origin_url             text,
  add column if not exists origin_comment         text,
  add column if not exists ads_campaign           text,
  add column if not exists interest_area          text,
  add column if not exists person_type            text,
  add column if not exists company_incorporated   boolean;

-- D2 · Indicado Por: pessoa do CRM (FK) OU texto livre, nunca os dois. A FK é composta para a checagem recusar contato de
-- OUTRA organização; `on delete set null (coluna)` não apaga o negócio se a pessoa sair.
do $fk$
begin
  if not exists (select 1 from pg_constraint where conname = 'crm_leads_referred_by_contact_fk' and conrelid = 'public.crm_leads'::regclass) then
    alter table public.crm_leads add constraint crm_leads_referred_by_contact_fk
      foreign key (organization_id, referred_by_contact_id)
      references public.contacts (organization_id, id)
      on delete set null (referred_by_contact_id)
      not valid;
  end if;
end $fk$;

do $fk$
begin
  if exists (select 1 from pg_constraint where conname = 'crm_leads_referred_by_contact_fk' and conrelid = 'public.crm_leads'::regclass and not convalidated) then
    alter table public.crm_leads validate constraint crm_leads_referred_by_contact_fk;
  end if;
end $fk$;

-- Checagens: toda linha antiga as satisfaz (as colunas nascem nulas). `person_type` é vocabulário FECHADO de dois valores;
-- `origin` e `interest_area` ficam SEM lista (D3, D4: o vocabulário vive em `organizations.settings.lead_vocabularies`).
do $chk$
begin
  if not exists (select 1 from pg_constraint where conname = 'crm_leads_referred_by_exclusivo_check' and conrelid = 'public.crm_leads'::regclass) then
    alter table public.crm_leads add constraint crm_leads_referred_by_exclusivo_check
      check (num_nonnulls(referred_by_contact_id, referred_by_text) <= 1);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'crm_leads_person_type_check' and conrelid = 'public.crm_leads'::regclass) then
    alter table public.crm_leads add constraint crm_leads_person_type_check
      check (person_type is null or person_type in ('pf', 'pj'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'crm_leads_campos_do_negocio_tamanho_check' and conrelid = 'public.crm_leads'::regclass) then
    alter table public.crm_leads add constraint crm_leads_campos_do_negocio_tamanho_check
      check (
            (referred_by_text is null or char_length(referred_by_text) <= 200)
        and (origin           is null or char_length(origin)           <= 100)
        and (origin_url       is null or char_length(origin_url)       <= 2000)
        and (origin_comment   is null or char_length(origin_comment)   <= 1000)
        and (ads_campaign     is null or char_length(ads_campaign)     <= 200)
        and (interest_area    is null or char_length(interest_area)    <= 100)
      );
  end if;
end $chk$;

-- Índices parciais: só os três campos que a lista filtra (RF-3).
create index if not exists idx_crm_leads_origin
  on public.crm_leads (organization_id, origin) where origin is not null;
create index if not exists idx_crm_leads_ads_campaign
  on public.crm_leads (organization_id, ads_campaign) where ads_campaign is not null;
create index if not exists idx_crm_leads_interest_area
  on public.crm_leads (organization_id, interest_area) where interest_area is not null;

-- Quem lê o catálogo (psql, Supabase Studio, MCP) tem de achar a diferença entre os dois campos sem abrir a spec.
comment on column public.crm_leads.source is
  'Canal técnico de entrada do negócio (manual, webhook, whatsapp, automation, reactivation, planilha). Imutável pela tela; compõe a chave de idempotência uniq_crm_leads_org_source_external.';
comment on column public.crm_leads.origin is
  'Origem comercial do negócio (ex.: Indicação, Google Ads), escolhida pelo vendedor ou mapeada do RD Station. Vocabulário aberto em organizations.settings.lead_vocabularies; não entra na idempotência.';
