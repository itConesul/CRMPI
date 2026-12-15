-- ---- custo da RLS: fn_user_role_in_org deixa de chamar fn_support_context() duas vezes por linha (migration 0272) ----
-- Issue #332, decisão do dono do produto na #72 em 2026-12-15 (correção aprovada como migration PRÓPRIA, antes da T1 do
-- painel de supervisão). Só troca o CORPO de uma função existente: nenhuma tabela, coluna, índice, política nem grant
-- muda, e a ASSINATURA (uuid → text, security definer, search_path fixo) é a mesma. Idempotente (create or replace).
--
-- O que custava: o corpo antigo lia `s->>'status'` e `s->>'organization_id'` de um subselect `(select fn_support_context() s)`,
-- e o planejador ACHATA esse subselect, duplicando a chamada de `fn_support_context()` (que faz três joins) a cada uso.
-- A política `conversations_select` chama o papel por linha: medido, 0,56 ms por chamada, 75% do custo da política.
--
-- O que muda, e só isto:
--   1. `offset 0` no subselect — barreira de otimização: `fn_support_context()` é avaliada UMA vez por chamada.
--   2. atalho: `fn_support_context()` só é chamada quando o usuário tem alguma sessão de suporte ABERTA
--      (`ended_at is null`, a mesma condição da função, sem as demais). Quem não tem — quase todo mundo, quase sempre —
--      não paga os três joins, e o resultado é o mesmo: com nenhuma linha aberta a função devolve `null`.
-- A semântica NÃO muda: sessão ativa para a org pedida → 'admin' (full) ou 'viewer' (readonly); senão o papel de
-- `user_organizations` (revogado = sem papel). O invariante `tests/invariants/fn-user-role-in-org-equivalencia.test.ts`
-- compara o corpo novo com o antigo, papel a papel e estado a estado.
create or replace function public.fn_user_role_in_org(p_org uuid)
returns text language sql stable security definer set search_path = public as $f$
  select case
           when c.s->>'status' = 'active' and (c.s->>'organization_id')::uuid = p_org
             then case when c.s->>'access_mode' = 'full' then 'admin' else 'viewer' end
           else (select uo.role from public.user_organizations uo
                  where uo.user_id = auth.uid() and uo.organization_id = p_org and uo.revoked_at is null
                  limit 1)
         end
    from (select case
                   when exists (select 1 from public.platform_support_sessions ps
                                 where ps.actor_user_id = auth.uid() and ps.ended_at is null)
                     then public.fn_support_context()
                 end as s
          offset 0) c;
$f$;
revoke execute on function public.fn_user_role_in_org(uuid) from public, anon;
grant  execute on function public.fn_user_role_in_org(uuid) to authenticated, service_role;
