-- 0277 — P1d-1 do piloto: as tabelas operacionais e as filhas do atendimento deixam de ser abertas a qualquer membro
-- (docs/piloto/p1d-lista.md; decisões do dono em 2026-12-16).
--
-- O QUE MEDIU: policy só-de-organização E privilégio concedido a `authenticated` (as duas condições; uma sem a outra não
-- expõe nada). Das tabelas da lista, `job_queue`, `lead_state_transitions`, `ai_invocations` e `ai_router_decisions` NÃO têm
-- GRANT a `authenticated` e já estão fechadas por isso: esta migration não mexe nelas (o teste vigia que o GRANT não volte).
--
--  * `send_ledger` ............ a policy `FOR ALL` de organização sai. Ninguém a lê pela sessão (só o servidor): a sessão não alcança nada.
--  * `llm_calls` .............. ligado: SÓ o `admin` lê (o gerente não: o dado guarda trecho de conversa sem filtro de unidade). Desligado, como hoje: todo membro.
--  * `ai_agent_runs` .......... idem; o atendente deixa de ler até a execução da conversa que ele vê. A escrita é só do servidor.
--  * `before_send_traces` ..... lê quem vê o CONTATO (a tela "por que o envio foi retido" continua); linha sem contato: só o admin, ligado.
--  * `cron_jobs` .............. idem na leitura; INSERT de `agent` para contato que vê (o follow-up que a pessoa autoriza). Não há
--                               UPDATE nem DELETE pela sessão (já não havia GRANT).
--  * `crm_lead_scores`, `crm_lead_risk_states` ... seguem o NEGÓCIO na leitura; a escrita é só do servidor.
--  * `crm_lead_activities` (INSERT) e `crm_lead_links` (INSERT/UPDATE/DELETE) ... papel `agent` ou mais, e negócio visível (ligado).
--
-- DESLIGADO: as leituras que têm tela continuam como hoje (todo membro); `send_ledger` e as escritas pela sessão saem nas duas
-- posições do interruptor, porque nenhum fluxo legítimo as usa. O papel mínimo `agent` na escrita de atividade e vínculo vale nas duas
-- (o leitor nunca escreveu pela rota; agora também não pelo banco).
--
-- As funções novas moram em `private_acesso` (fora do PostgREST), `security definer`, `stable`, search_path blindado;
-- `revoke ... from public, anon` + grant só a quem precisa (as duas origens). Idempotente.

-- O papel do usuário na organização, dentro do contexto lido uma vez por comando (`public.fn_ctx_alcance`).
-- Leitura operacional: desligado, todo membro (como hoje); ligado, SÓ o `admin` (decisão do dono, 2026-12-16: `llm_calls` guarda trecho
-- de conversa sem filtro de unidade, então a leitura do gerente vazaria conversa de outra unidade; a IA está fora da Fase 1).
create or replace function private_acesso.fn_leitura_operacional_ctx(p_org uuid, p_ctx jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    case when e.papel is null then false
         when not e.ligado then true
         else e.papel = 'admin' end, false)
    from (select p_ctx -> p_org::text ->> 'papel' as papel,
                 coalesce((p_ctx -> p_org::text ->> 'ligado')::boolean, false) as ligado) e;
$$;
revoke all on function private_acesso.fn_leitura_operacional_ctx(uuid, jsonb) from public, anon;
grant execute on function private_acesso.fn_leitura_operacional_ctx(uuid, jsonb) to authenticated, service_role;

-- Filha de NEGÓCIO: desligado, todo membro (como hoje); ligado, quem vê o negócio. `p_lead` nulo ou de outra organização: não.
create or replace function private_acesso.fn_lead_id_ctx(p_org uuid, p_lead uuid, p_ctx jsonb, p_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    case when e.papel is null then false
         when not e.ligado then true
         else exists (select 1 from public.crm_leads l
                       where l.id = p_lead and l.organization_id = p_org
                         and private_acesso.fn_lead_visible_ctx(p_org, l.pipeline_id, l.owner_user_id, e.papel, e.ligado, e.modo, p_uid)) end, false)
    from (select p_ctx -> p_org::text ->> 'papel' as papel,
                 coalesce((p_ctx -> p_org::text ->> 'ligado')::boolean, false) as ligado,
                 p_ctx -> p_org::text ->> 'modo' as modo) e;
$$;
revoke all on function private_acesso.fn_lead_id_ctx(uuid, uuid, jsonb, uuid) from public, anon;
grant execute on function private_acesso.fn_lead_id_ctx(uuid, uuid, jsonb, uuid) to authenticated, service_role;

-- Filha de CONTATO: desligado, todo membro; ligado, quem vê o contato. Linha SEM contato: só o admin, ligado.
create or replace function private_acesso.fn_contato_ou_admin_ctx(p_org uuid, p_contact uuid, p_ctx jsonb, p_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    case when e.papel is null then false
         when not e.ligado then true
         when p_contact is null then e.papel = 'admin'
         else private_acesso.fn_can_view_contact_ctx(p_org, p_contact, p_ctx, p_uid) end, false)
    from (select p_ctx -> p_org::text ->> 'papel' as papel,
                 coalesce((p_ctx -> p_org::text ->> 'ligado')::boolean, false) as ligado) e;
$$;
revoke all on function private_acesso.fn_contato_ou_admin_ctx(uuid, uuid, jsonb, uuid) from public, anon;
grant execute on function private_acesso.fn_contato_ou_admin_ctx(uuid, uuid, jsonb, uuid) to authenticated, service_role;

-- ---- as políticas ----

-- send_ledger: só o servidor.
drop policy if exists tenant_isolation_send_ledger_all on public.send_ledger;

-- llm_calls
drop policy if exists tenant_isolation_llm_calls_all on public.llm_calls;
drop policy if exists llm_calls_select on public.llm_calls;
create policy llm_calls_select on public.llm_calls for select to authenticated using (
  (select public.fn_is_platform_admin())
  or ((organization_id in (select public.fn_user_org_ids()))
      and private_acesso.fn_leitura_operacional_ctx(organization_id, (select public.fn_ctx_alcance())))
);

-- ai_agent_runs: a leitura por conversa (restritiva, `conversa_visivel_ai_agent_runs_*`) continua valendo por cima.
drop policy if exists tenant_isolation_ai_agent_runs_all on public.ai_agent_runs;
drop policy if exists ai_agent_runs_select on public.ai_agent_runs;
create policy ai_agent_runs_select on public.ai_agent_runs for select to authenticated using (
  (select public.fn_is_platform_admin())
  or ((organization_id in (select public.fn_user_org_ids()))
      and private_acesso.fn_leitura_operacional_ctx(organization_id, (select public.fn_ctx_alcance())))
);

-- before_send_traces: herda o contato.
drop policy if exists tenant_isolation_before_send_traces_all on public.before_send_traces;
drop policy if exists before_send_traces_select on public.before_send_traces;
create policy before_send_traces_select on public.before_send_traces for select to authenticated using (
  (select public.fn_is_platform_admin())
  or ((organization_id in (select public.fn_user_org_ids()))
      and private_acesso.fn_contato_ou_admin_ctx(organization_id, contact_id, (select public.fn_ctx_alcance()), (select auth.uid())))
);

-- cron_jobs: herda o contato na leitura; o INSERT é do `agent` para contato que vê (a restritiva `cron_jobs_insert_agent` segue
-- exigindo `kind = 'at'` e `job_kind = 'followup_turn'`).
drop policy if exists tenant_isolation_cron_jobs_all on public.cron_jobs;
drop policy if exists cron_jobs_select on public.cron_jobs;
drop policy if exists cron_jobs_insert on public.cron_jobs;
create policy cron_jobs_select on public.cron_jobs for select to authenticated using (
  (select public.fn_is_platform_admin())
  or ((organization_id in (select public.fn_user_org_ids()))
      and private_acesso.fn_contato_ou_admin_ctx(organization_id, contact_id, (select public.fn_ctx_alcance()), (select auth.uid())))
);
create policy cron_jobs_insert on public.cron_jobs for insert to authenticated with check (
  (select public.fn_is_platform_admin())
  or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'agent')
      and private_acesso.fn_contato_ou_admin_ctx(organization_id, contact_id, (select public.fn_ctx_alcance()), (select auth.uid())))
);

-- crm_lead_scores e crm_lead_risk_states: seguem o negócio; a escrita é do servidor.
drop policy if exists tenant_isolation_crm_lead_scores_all on public.crm_lead_scores;
drop policy if exists crm_lead_scores_select on public.crm_lead_scores;
create policy crm_lead_scores_select on public.crm_lead_scores for select to authenticated using (
  (select public.fn_is_platform_admin())
  or ((organization_id in (select public.fn_user_org_ids()))
      and private_acesso.fn_lead_id_ctx(organization_id, lead_id, (select public.fn_ctx_alcance()), (select auth.uid())))
);
drop policy if exists tenant_isolation_crm_lead_risk_states_all on public.crm_lead_risk_states;
drop policy if exists crm_lead_risk_states_select on public.crm_lead_risk_states;
create policy crm_lead_risk_states_select on public.crm_lead_risk_states for select to authenticated using (
  (select public.fn_is_platform_admin())
  or ((organization_id in (select public.fn_user_org_ids()))
      and private_acesso.fn_lead_id_ctx(organization_id, lead_id, (select public.fn_ctx_alcance()), (select auth.uid())))
);

-- crm_lead_activities (INSERT) e crm_lead_links (INSERT/UPDATE/DELETE): `agent` ou mais, e o negócio visível (ligado).
drop policy if exists crm_lead_activities_insert on public.crm_lead_activities;
create policy crm_lead_activities_insert on public.crm_lead_activities for insert with check (
  (select public.fn_is_platform_admin())
  or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'agent')
      and private_acesso.fn_lead_id_ctx(organization_id, lead_id, (select public.fn_ctx_alcance()), (select auth.uid())))
);
drop policy if exists crm_lead_links_insert on public.crm_lead_links;
drop policy if exists crm_lead_links_update on public.crm_lead_links;
drop policy if exists crm_lead_links_delete on public.crm_lead_links;
create policy crm_lead_links_insert on public.crm_lead_links for insert with check (
  (select public.fn_is_platform_admin())
  or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'agent')
      and private_acesso.fn_lead_id_ctx(organization_id, lead_id, (select public.fn_ctx_alcance()), (select auth.uid())))
);
create policy crm_lead_links_update on public.crm_lead_links for update using (
  (select public.fn_is_platform_admin())
  or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'agent')
      and private_acesso.fn_lead_id_ctx(organization_id, lead_id, (select public.fn_ctx_alcance()), (select auth.uid())))
) with check (
  (select public.fn_is_platform_admin())
  or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'agent')
      and private_acesso.fn_lead_id_ctx(organization_id, lead_id, (select public.fn_ctx_alcance()), (select auth.uid())))
);
create policy crm_lead_links_delete on public.crm_lead_links for delete using (
  (select public.fn_is_platform_admin())
  or ((organization_id in (select public.fn_user_org_ids())) and public.fn_role_at_least(organization_id, 'agent')
      and private_acesso.fn_lead_id_ctx(organization_id, lead_id, (select public.fn_ctx_alcance()), (select auth.uid())))
);

notify pgrst, 'reload schema';
