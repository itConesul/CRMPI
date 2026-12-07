-- 0259 — Unidades: o nível acima do departamento (spec 263, PR1)
--
-- Cria `organization_units` e `departments.unit_id`. É a metade ADITIVA: NÃO troca nenhuma policy
-- existente e NÃO muda quem vê o quê. Quem passa a usar a unidade para decidir visibilidade é o PR4b,
-- atrás do interruptor `settings.unit_access.enabled` (desligado de fábrica). Spec:
-- docs/specs/sdd/263-unidades-departamentos-funis/02-design.md §3.1.
--
-- Nenhuma linha existente muda de comportamento: todo departamento tem `unit_id` nulo ("sem unidade")
-- e continua como hoje. Não há backfill.
--
-- A integridade entre organizações é CONSTRAINT, não teste: a unidade de um departamento tem de ser da
-- MESMA organização dele (FK composta). A FK é NO ACTION: apagar uma unidade com departamento falha com
-- 23503 (a API traduz em 409 `unit_not_empty`) e apagar unidade vazia funciona. Nunca devolve o
-- departamento a "sem unidade" em silêncio (a mesma lição da 0239).
--
-- Sem função nova em `public`: o trigger de `updated_at` reusa `fn_set_updated_at()`.

create table if not exists public.organization_units (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name            text not null check (length(btrim(name)) between 1 and 60),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, organization_id)
);

create unique index if not exists uq_organization_units_org_name
  on public.organization_units (organization_id, lower(btrim(name)));

drop trigger if exists organization_units_updated_at on public.organization_units;
create trigger organization_units_updated_at before update on public.organization_units
  for each row execute function public.fn_set_updated_at();

alter table public.departments add column if not exists unit_id uuid;

-- A coluna é nova e toda nula: a FK nasce validada sem varrer nada relevante.
do $$ begin
  if not exists (select 1 from pg_constraint
                  where conname = 'departments_unit_fk'
                    and conrelid = 'public.departments'::regclass) then
    alter table public.departments add constraint departments_unit_fk
      foreign key (unit_id, organization_id)
      references public.organization_units (id, organization_id);
  end if;
end $$;

create index if not exists idx_departments_unit
  on public.departments (organization_id, unit_id)
  where unit_id is not null;

-- RLS por comando (nunca FOR ALL): leitura para quem é membro da organização; escrita só `admin`.
alter table public.organization_units enable row level security;

drop policy if exists "organization_units_select" on public.organization_units;
create policy "organization_units_select" on public.organization_units
  for select using (organization_id in (select public.fn_user_org_ids()));

drop policy if exists "organization_units_insert" on public.organization_units;
create policy "organization_units_insert" on public.organization_units
  for insert with check (public.fn_role_at_least(organization_id, 'admin'));

drop policy if exists "organization_units_update" on public.organization_units;
create policy "organization_units_update" on public.organization_units
  for update using (public.fn_role_at_least(organization_id, 'admin'))
  with check (public.fn_role_at_least(organization_id, 'admin'));

drop policy if exists "organization_units_delete" on public.organization_units;
create policy "organization_units_delete" on public.organization_units
  for delete using (public.fn_role_at_least(organization_id, 'admin'));

-- Sessão de suporte somente-leitura: o laço do baseline só alcança tabela que JÁ EXISTE quando roda;
-- esta nasce depois dele, então repetimos as 3 policies restritivas com a mesma definição (idempotente).
do $sup$
declare t text;
begin
  foreach t in array array['organization_units'] loop
    execute format('drop policy if exists support_write_insert on public.%I', t);
    execute format('create policy support_write_insert on public.%I as restrictive for insert to authenticated with check (public.fn_support_write_allowed(organization_id))', t);
    execute format('drop policy if exists support_write_update on public.%I', t);
    execute format('create policy support_write_update on public.%I as restrictive for update to authenticated using (public.fn_support_write_allowed(organization_id)) with check (public.fn_support_write_allowed(organization_id))', t);
    execute format('drop policy if exists support_write_delete on public.%I', t);
    execute format('create policy support_write_delete on public.%I as restrictive for delete to authenticated using (public.fn_support_write_allowed(organization_id))', t);
  end loop;
end $sup$;
