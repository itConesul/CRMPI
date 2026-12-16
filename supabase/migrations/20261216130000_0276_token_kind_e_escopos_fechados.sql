-- PILOTO · P1c — o token de API deixa de ter dono-que-é-pessoa no runtime, e a criação fica fechada.
-- Decisão do dono (2026-12-15): só o administrador cria token, logo os dados que o token lê são os da organização inteira (client de
-- serviço, sem regra de funil/unidade/contato: o alcance de um admin, coerente com a matriz de `docs/piloto/hierarquia-e-acesso.md`). O "caminho completo" (actor_user_id + pool sob
-- RLS + teto de papel) é trabalho pós-piloto, descrito no mesmo doc.
--
--  1. `api_tokens.kind` (`user` | `runtime`). O token efêmero do agente nativo é `runtime`, sem `created_by` (dono estável:
--     nenhum), e `validateBearerToken` o recusa por HTTP. `created_by` passa a aceitar nulo, mas só para `runtime`.
--  2. `fn_criar_api_token`: só cria quem é admin da organização, e os escopos vêm de uma lista fechada (a mesma de
--     `lib/mcp/escopos.ts`; o teste `tests/invariants/token-so-admin-cria.test.ts` garante a equivalência: mudou a lista, mude as duas).
alter table public.api_tokens add column if not exists kind text not null default 'user';

-- Tokens efêmeros que já existem (prefixo `dsk_run_`, escopo `actor:ai_agent`, gravados só pelo servidor) passam a `runtime`.
-- Antes da constraint, para o `update.sh` de um clone com linha antiga não quebrar.
update public.api_tokens set kind = 'runtime'
 where kind = 'user' and prefix like 'dsk\_run\_%' and scopes ? 'actor:ai_agent';

alter table public.api_tokens alter column created_by drop not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'api_tokens_kind_check' and conrelid = 'public.api_tokens'::regclass) then
    alter table public.api_tokens add constraint api_tokens_kind_check check (kind in ('user', 'runtime'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'api_tokens_dono_conforme_o_tipo' and conrelid = 'public.api_tokens'::regclass) then
    alter table public.api_tokens add constraint api_tokens_dono_conforme_o_tipo check (kind = 'runtime' or created_by is not null);
  end if;
end $$;

create or replace function public.fn_criar_api_token(
  p_organization_id uuid, p_created_by uuid, p_name text, p_prefix text, p_token_hash bytea,
  p_scopes jsonb, p_expires_at timestamptz, p_department_scope text, p_department_ids uuid[]
) returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid;
begin
  -- Só o administrador da organização cria token (P1c). A rota já exige `admin`; a trava aqui vale para quem chegar à função.
  if not exists (
    select 1 from public.user_organizations uo
     where uo.user_id = p_created_by and uo.organization_id = p_organization_id
       and uo.role = 'admin' and uo.revoked_at is null
  ) then
    raise exception 'só o administrador da organização cria token' using errcode = '42501';
  end if;
  -- Escopos: lista fechada, no máximo um papel; nada é aceito "por engano" nem vira `agent` em silêncio.
  if p_scopes is null or jsonb_typeof(p_scopes) <> 'array' or jsonb_array_length(p_scopes) = 0 then
    raise exception 'escopo: o token precisa de ao menos um escopo' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_scopes) e
     where jsonb_typeof(e) <> 'string'
        or (e #>> '{}') not in ('mcp:read','mcp:write','role:viewer','role:agent','role:manager','role:admin','contacts:read','contacts:write','leads:read','leads:write','messages:read','messages:write','audit:read')
  ) then
    raise exception 'escopo desconhecido' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_array_elements_text(p_scopes) s where s like 'role:%') > 1 then
    raise exception 'escopo: um token leva no máximo um papel' using errcode = '22023';
  end if;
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
