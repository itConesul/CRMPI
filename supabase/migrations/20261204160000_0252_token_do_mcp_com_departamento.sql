-- PRD-01 / #67, T3.6, tarefa T1 (decisão F1 do dono, 2026-11-25; spec e schema aprovados em 2026-12-04, #225).
-- O token do MCP passa a ter ALCANCE: `department_scope` ('departments' por padrão, 'organization' só por escolha explícita) e,
-- para o primeiro, os setores em `api_token_departments`. Esta migration SÓ cria a estrutura: o filtro que a LÊ é a T2 a T4.
-- Spec: docs/specs/sdd/67-t3-6-mcp-com-departamento/ (`02-design.md` §3 é este SQL).
--
-- O alcance só é escrito pelo SERVIDOR. `api_tokens_admin_only` deixa o `admin` escrever pela sessão; sem a trava, o alcance mudaria
-- sem audit (Q-3, RF-9). O grant é por COLUNA e deixa de fora só `department_scope`: criar e revogar pela sessão seguem
-- funcionando, inclusive numa imagem anterior em rollback, que cria token restrito pelo padrão da coluna. Coluna nova em
-- `api_tokens` precisa entrar nesse grant se a sessão for escrevê-la.
--
-- O padrão é `departments` inclusive para as linhas que já existem (Q-1): com o isolamento ligado, os tokens atuais ficam restritos
-- às conversas sem setor, e ver a empresa inteira exige um token novo com essa escolha.
--
-- Idempotente e auto-curativa: re-aplicar pelo `update.sh` não duplica coluna, índice, tabela, policy nem função.

alter table public.api_tokens
  add column if not exists department_scope text not null default 'departments'
  check (department_scope in ('organization','departments'));

-- Chave para a FK composta dos vínculos (a primária já é única; o índice dá o PAR).
create unique index if not exists uq_api_tokens_id_org on public.api_tokens (id, organization_id);

create table if not exists public.api_token_departments (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  api_token_id  uuid not null,
  department_id uuid not null,
  primary key (api_token_id, department_id),
  foreign key (api_token_id, organization_id) references public.api_tokens (id, organization_id) on delete cascade,
  foreign key (department_id, organization_id) references public.departments (id, organization_id) on delete cascade
);

-- Vínculos: a sessão do admin SÓ LÊ.
alter table public.api_token_departments enable row level security;
drop policy if exists api_token_departments_admin_le on public.api_token_departments;
create policy api_token_departments_admin_le on public.api_token_departments for select
  using (public.fn_role_at_least(organization_id, 'admin') or public.fn_is_platform_admin());
revoke all on public.api_token_departments from public, anon, authenticated;
grant select on public.api_token_departments to authenticated;
grant all on public.api_token_departments to service_role;

-- api_tokens: a sessão continua criando e revogando, mas NÃO escreve `department_scope`.
revoke insert, update on public.api_tokens from anon, authenticated;
grant insert (id, organization_id, created_by, name, prefix, token_hash, scopes, last_used_at, last_used_ip,
              expires_at, revoked_at, revoked_by, created_at, updated_at),
      update (id, organization_id, created_by, name, prefix, token_hash, scopes, last_used_at, last_used_ip,
              expires_at, revoked_at, revoked_by, created_at, updated_at)
  on public.api_tokens to authenticated;

-- Criação em UMA transação; só o servidor executa. `security invoker`: quem a executa é o `service_role`, que não precisa de elevação.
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
