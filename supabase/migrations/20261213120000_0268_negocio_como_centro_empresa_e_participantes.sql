-- ---- negócio como centro: empresa do negócio e participantes (migration 0268) ----
-- Spec docs/specs/sdd/negocio-como-centro/ (T1), aprovada pelo dono em 2026-12-13 (D1 a D7).
-- O negócio ganha a SUA empresa (independente de `contacts.company_id`) e uma lista de participantes além da pessoa
-- principal (`crm_leads.contact_id`). Só ADICIONA: coluna nullable e tabela nova e vazia. Idempotente.
-- O navegador só LÊ participantes; criar, trocar e remover é do servidor (service_role), com audit.

-- O PAR que a FK composta de participantes referencia. `id` já é a chave primária; o índice só dá o par ao Postgres.
create unique index if not exists contacts_id_organization_id_key
  on public.contacts (id, organization_id);

-- D1 · `crm_leads.company_id`: empresa do negócio. FK composta (a checagem de FK não passa pela RLS, então é ela que recusa
-- empresa de OUTRA organização); `on delete set null (company_id)` não apaga o negócio se a empresa sair.
alter table public.crm_leads add column if not exists company_id uuid;

do $fk$
begin
  if not exists (select 1 from pg_constraint where conname = 'crm_leads_company_fk' and conrelid = 'public.crm_leads'::regclass) then
    alter table public.crm_leads add constraint crm_leads_company_fk
      foreign key (organization_id, company_id)
      references public.crm_companies (organization_id, id)
      on delete set null (company_id)
      not valid;
  end if;
end $fk$;

-- VALIDATE à parte: o lock não bloqueia leitura nem escrita. A coluna acabou de nascer, toda nula (FK não valida `null`).
do $fk$
begin
  if exists (select 1 from pg_constraint where conname = 'crm_leads_company_fk' and conrelid = 'public.crm_leads'::regclass and not convalidated) then
    alter table public.crm_leads validate constraint crm_leads_company_fk;
  end if;
end $fk$;

create index if not exists idx_crm_leads_company
  on public.crm_leads (organization_id, company_id) where company_id is not null;

-- D4 · Backfill: copia a empresa que a pessoa do negócio tem HOJE, uma vez, só onde o negócio ainda não tem empresa. Sem ID
-- fixo, na MESMA organização, e sem gatilho de sincronia depois (seria o mesmo dado em dois lugares, sincronizado).
-- Re-aplicar é um no-op: a condição `company_id is null` exclui o que já foi preenchido.
update public.crm_leads l
   set company_id = c.company_id
  from public.contacts c
 where l.contact_id = c.id
   and c.organization_id = l.organization_id
   and l.company_id is null
   and c.company_id is not null;

-- D2 · Participantes: outras pessoas no negócio, com um papel opcional. A principal fica em `crm_leads.contact_id`.
-- O vocabulário do papel é ABERTO (sem CHECK de lista), só com limite de tamanho.
create table if not exists public.crm_lead_participants (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations(id) on delete cascade,
  lead_id            uuid not null,
  -- FK SIMPLES, além da composta: `fn_mesclar_contatos` só reponta FKs de UMA coluna (lê o catálogo e pula as compostas). Sem
  -- esta, participante de contato mesclado ficaria apontando para a lápide, em silêncio.
  contact_id         uuid not null references public.contacts(id) on delete cascade,
  role               text,
  created_at         timestamptz not null default now(),
  created_by_user_id uuid references auth.users(id) on delete set null,
  constraint crm_lead_participants_lead_fk foreign key (lead_id, organization_id)
    references public.crm_leads (id, organization_id) on delete cascade,
  constraint crm_lead_participants_contact_org_fk foreign key (contact_id, organization_id)
    references public.contacts (id, organization_id) on delete cascade,
  constraint crm_lead_participants_unique unique (lead_id, contact_id),
  constraint crm_lead_participants_role_check
    check (role is null or char_length(btrim(role)) between 1 and 60)
);

create index if not exists idx_crm_lead_participants_contact
  on public.crm_lead_participants (organization_id, contact_id);

alter table public.crm_lead_participants enable row level security;

revoke all on table public.crm_lead_participants from public, anon, authenticated;
grant select on table public.crm_lead_participants to authenticated;
grant all on table public.crm_lead_participants to service_role;

-- Participante é visível a quem vê o NEGÓCIO. O `exists` roda sob a RLS de quem consulta e repete `fn_can_view_lead` de
-- propósito: organização, unidade, departamento e funil vêm do próprio negócio, e nenhuma política nova os reescreve.
drop policy if exists crm_lead_participants_select on public.crm_lead_participants;
create policy crm_lead_participants_select on public.crm_lead_participants
  for select to authenticated using (
    exists (select 1 from public.crm_leads l
             where l.id = crm_lead_participants.lead_id
               and l.organization_id = crm_lead_participants.organization_id
               and public.fn_can_view_lead(l.organization_id, l.owner_user_id, l.pipeline_id))
  );
