-- 0266 — Assistente de ativação do acesso por unidade (spec 263, PR8)
--
-- Duas funções para o assistente, ambas SÓ do servidor (`service_role`), sem argumento de ator que um cliente possa forjar:
--  * `fn_unit_access_preview(org)` — o que mudaria para cada grupo se o interruptor fosse ligado, calculado em modo leitura
--    (conta, não aplica nem liga nada). Mostra ANTES de ligar: quantos atendentes ficariam sem funil, quantos cards deixariam
--    de ser vistos pelo dono (Q-8), quantos gerentes sem unidade, quanto dado antigo (sem departamento/unidade) segue aberto.
--  * `fn_unit_access_grant_all(org, ator)` — o atalho EXPLÍCITO "liberar todos os funis atuais aos atendentes atuais" (RF-15):
--    insere o que falta em `user_pipeline_access` para todo `agent`/`viewer` ativo × todo funil não arquivado. Idempotente.
-- Nenhuma das duas liga o interruptor: quem liga é a rota `PATCH /settings/unit-access`, que exige o isolamento por setor.

create or replace function public.fn_unit_access_preview(p_org uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with operadores as (
    select m.user_id from public.user_organizations m
     where m.organization_id = p_org and m.revoked_at is null and m.role in ('agent', 'viewer')
  ), funis as (
    select p.id, p.department_id from public.crm_pipelines p where p.organization_id = p_org and not p.is_archived
  )
  select jsonb_build_object(
    'operadores', (select count(*) from operadores),
    'operadores_sem_nenhum_funil', (select count(*) from operadores o
        where not exists (select 1 from public.user_pipeline_access a where a.organization_id = p_org and a.user_id = o.user_id)),
    'cards_que_saem_de_vista_do_dono', (select count(*) from public.crm_leads l join operadores o on o.user_id = l.owner_user_id
        where l.organization_id = p_org and l.status = 'open'
          and not exists (select 1 from public.user_pipeline_access a
                           where a.organization_id = p_org and a.user_id = l.owner_user_id and a.pipeline_id = l.pipeline_id)),
    'gerentes', (select count(*) from public.user_organizations m where m.organization_id = p_org and m.revoked_at is null and m.role = 'manager'),
    'gerentes_sem_unidade', (select count(*) from public.user_organizations m
        where m.organization_id = p_org and m.revoked_at is null and m.role = 'manager'
          and not exists (select 1 from public.manager_units u where u.organization_id = p_org and u.user_id = m.user_id)),
    'funis', (select count(*) from funis),
    'funis_sem_departamento', (select count(*) from funis where department_id is null),
    'departamentos', (select count(*) from public.departments d where d.organization_id = p_org),
    'departamentos_sem_unidade', (select count(*) from public.departments d where d.organization_id = p_org and d.unit_id is null),
    'numeros_sem_departamento', (select count(*) from public.channel_sessions c where c.organization_id = p_org and c.archived_at is null and c.department_id is null)
  );
$$;
revoke all on function public.fn_unit_access_preview(uuid) from public, anon, authenticated;
grant execute on function public.fn_unit_access_preview(uuid) to service_role;

create or replace function public.fn_unit_access_grant_all(p_org uuid, p_actor uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  with novas as (
    insert into public.user_pipeline_access (organization_id, pipeline_id, user_id, granted_by)
    select p_org, p.id, m.user_id, p_actor
      from public.user_organizations m
      cross join public.crm_pipelines p
     where m.organization_id = p_org and m.revoked_at is null and m.role in ('agent', 'viewer')
       and p.organization_id = p_org and not p.is_archived
    on conflict do nothing
    returning 1
  ) select count(*) into v_n from novas;
  return coalesce(v_n, 0);
end $$;
revoke all on function public.fn_unit_access_grant_all(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fn_unit_access_grant_all(uuid, uuid) to service_role;

-- O isolamento por departamento não se desliga por baixo do acesso por unidade (revisão do #276). Ligar a unidade exige o
-- setor ligado (Q-1, na rota); aqui o banco recusa a TRANSIÇÃO inversa: `department_isolation.enabled` deixando de ser `true`
-- enquanto `unit_access.enabled` continua `true`. Desligar os dois de uma vez, só a unidade, ou mexer em outra chave passa.
-- É trava de transição (e não de estado) para o `update.sh` não quebrar organização que já esteja nesse estado.
create or replace function public.fn_guard_isolamento_sob_unidades() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(new.settings #> '{unit_access,enabled}' = 'true'::jsonb, false)
     and coalesce(old.settings #> '{department_isolation,enabled}' = 'true'::jsonb, false)
     and not coalesce(new.settings #> '{department_isolation,enabled}' = 'true'::jsonb, false) then
    raise exception 'department_isolation_required_by_unit_access' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function public.fn_guard_isolamento_sob_unidades() from public, anon, authenticated;
drop trigger if exists organizations_guard_isolamento_sob_unidades on public.organizations;
create trigger organizations_guard_isolamento_sob_unidades
  before update of settings on public.organizations
  for each row execute function public.fn_guard_isolamento_sob_unidades();
