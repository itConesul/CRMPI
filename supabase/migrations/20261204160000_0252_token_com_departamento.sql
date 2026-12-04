-- PRD-01 / #67, T3.6 (T1): o token de API passa a ter alcance por departamento (decisão F1).
-- Spec e proposta de schema aprovadas pelo dono em 2026-12-04: docs/specs/sdd/67-t3-6-mcp-com-departamento/02-design.md §3.
-- Nada muda de comportamento aqui: quem passa a ler o alcance é a T2/T3. Tokens existentes nascem `departments` (Q-1).
-- Idempotente: o update.sh re-aplica o baseline. O baseline dá GRANT ALL em api_tokens a anon/authenticated no corpo e
-- este bloco o recolhe depois, a cada aplicação.

alter table public.api_tokens
  add column if not exists department_scope text not null default 'departments'
  check (department_scope in ('organization','departments'));
-- chave para a FK composta
create unique index if not exists uq_api_tokens_id_org on public.api_tokens (id, organization_id);

create table if not exists public.api_token_departments (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  api_token_id  uuid not null,
  department_id uuid not null,
  primary key (api_token_id, department_id),
  foreign key (api_token_id, organization_id) references public.api_tokens (id, organization_id) on delete cascade,
  foreign key (department_id, organization_id) references public.departments (id, organization_id) on delete cascade
);

-- vínculos: a sessão do admin SÓ LÊ
alter table public.api_token_departments enable row level security;
drop policy if exists api_token_departments_admin_le on public.api_token_departments;
create policy api_token_departments_admin_le on public.api_token_departments for select
  using (public.fn_role_at_least(organization_id, 'admin') or public.fn_is_platform_admin());
revoke all on public.api_token_departments from public, anon, authenticated;
grant select on public.api_token_departments to authenticated;
grant all on public.api_token_departments to service_role;

-- api_tokens: a sessão continua criando e revogando, mas NÃO escreve department_scope
revoke insert, update on public.api_tokens from anon, authenticated;
grant insert (id, organization_id, created_by, name, prefix, token_hash, scopes, last_used_at, last_used_ip,
              expires_at, revoked_at, revoked_by, created_at, updated_at),
      update (id, organization_id, created_by, name, prefix, token_hash, scopes, last_used_at, last_used_ip,
              expires_at, revoked_at, revoked_by, created_at, updated_at)
  on public.api_tokens to authenticated;

-- criação em UMA transação; só o servidor executa
create or replace function public.fn_criar_api_token(
  p_organization_id uuid, p_created_by uuid, p_name text, p_prefix text, p_token_hash bytea,
  p_scopes jsonb, p_expires_at timestamptz, p_department_scope text, p_department_ids uuid[]
) returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid;
begin
  if p_department_scope = 'organization' and coalesce(cardinality(p_department_ids), 0) > 0 then
    raise exception 'token da empresa inteira não leva departamento' using errcode = '22023';
  end if;
  insert into public.api_tokens
    (organization_id, created_by, name, prefix, token_hash, scopes, expires_at, department_scope)
  values
    (p_organization_id, p_created_by, p_name, p_prefix, p_token_hash, p_scopes, p_expires_at, p_department_scope)
  returning id into v_id;
  insert into public.api_token_departments (organization_id, api_token_id, department_id)
    select p_organization_id, v_id, d from unnest(coalesce(p_department_ids, '{}'::uuid[])) as d group by d;
  return v_id;
end $$;
revoke execute on function public.fn_criar_api_token(uuid, uuid, text, text, bytea, jsonb, timestamptz, text, uuid[])
  from public, anon, authenticated;
grant execute on function public.fn_criar_api_token(uuid, uuid, text, text, bytea, jsonb, timestamptz, text, uuid[])
  to service_role;
