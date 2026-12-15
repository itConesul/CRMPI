-- 0272 — descarta a sobrecarga de 2 argumentos de `fn_can_view_lead` (spec 263, PR4c / tarefa 4.8; P1a do piloto).
--
-- `fn_can_view_lead(org, dono)` decide só por papel e `visibility_mode`, SEM funil. A de 3 argumentos (0262) chamava a de 2
-- por dentro; enquanto a de 2 existisse, qualquer policy ou função nova que a chamasse por engano devolvia "pode ver" para
-- card de funil fora do alcance — com o `unit_access` ligado, vazamento entre unidades.
--
-- Provado ANTES de descartar (`tests/invariants/fn-can-view-lead-sem-sobrecarga-antiga.test.ts`, rodado sobre o estado de
-- antes): a ÚNICA chamadora da de 2 argumentos era a própria de 3; nenhuma policy, view ou outra função a usa. (Corpo de função
-- SQL não cria dependência no catálogo, então a prova é a leitura do texto de `pg_proc.prosrc`, `pg_policies` e `pg_views`.)
--
-- O que muda: a de 3 argumentos passa a ser AUTOSSUFICIENTE (o mesmo corpo da de 2, copiado: papel, dono, `visibility_mode`)
-- e só depois a de 2 é descartada. A regra não muda uma vírgula: `visibilidade-ts-igual-sql` compara a de 3 argumentos com o
-- espelho em TypeScript, e `visibilidade-chave-desligada-igual-a-antes` com a de 2 argumentos de antes.
--
-- Idempotente: `create or replace` + `drop function if exists`. Nenhum dado é tocado. Sem `revoke` novo: a de 3 argumentos já
-- tem os seus (0262) e o `create or replace` os preserva; reafirmados abaixo por clareza (as duas origens).

create or replace function public.fn_can_view_lead(p_org uuid, p_owner_user_id uuid, p_pipeline uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.fn_can_view_pipeline(p_org, p_pipeline)
     and case
           when public.fn_is_platform_admin() then true
           when public.fn_user_role_in_org(p_org) is null then false
           when public.fn_user_role_in_org(p_org) in ('viewer','manager','admin') then true
           when p_owner_user_id = auth.uid() then true
           else case coalesce(
                  (select o.settings->>'visibility_mode' from public.organizations o where o.id = p_org),
                  'own_and_unassigned')
                when 'all' then true
                when 'own_and_unassigned' then p_owner_user_id is null
                else false
              end
         end;
$$;
revoke all on function public.fn_can_view_lead(uuid, uuid, uuid) from public, anon;
grant execute on function public.fn_can_view_lead(uuid, uuid, uuid) to authenticated, service_role;

drop function if exists public.fn_can_view_lead(uuid, uuid);
