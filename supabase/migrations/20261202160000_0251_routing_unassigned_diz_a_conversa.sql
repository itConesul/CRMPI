-- PRD-01 / #67, T3.3b (T6 da spec; Q-3 aceita pelo dono em 2026-12-02). A função que abre o aviso `routing_unassigned`
-- ("uma conversa aguarda um responsável") passa a gravar a CONVERSA na coluna `agent_inbox_items.conversation_id` (migration 0250).
-- Spec: docs/specs/sdd/67-t3-3b-aviso-diz-a-conversa/.
--
-- É o ÚNICO emissor de aviso de conversa que roda em SQL (`lib/routing/worker.ts` chama esta função por RPC); os demais emissores
-- são código TypeScript e gravam a conversa pelo PR do código. Sem esta migration, a conversa sem responsável (o aviso que mais se
-- repete) ficaria com `conversation_id` nulo para sempre, e a regra da T4b a daria só a `manager`+.
--
-- ÚNICA mudança de comportamento do corpo: o `insert` grava `conversation_id = p_conversation`, e o `do update` do conflito também
-- (`conversation_id = excluded.conversation_id`), de modo que um aviso antigo reaberto se cura. Tudo mais é idêntico à 0228: a mesma
-- guarda (só conversa aberta e sem responsável), o mesmo texto, o mesmo `on conflict` por (organização, conversa, kind).
--
-- A FK composta da 0250 é satisfeita: a guarda do início já exige que a conversa EXISTA na MESMA organização (`p_org`).
--
-- Função em `public` nasce EXPOSTA: `revoke` das DUAS origens (PUBLIC e o grant direto a anon do ALTER DEFAULT PRIVILEGES do baseline)
-- e grant só a `service_role`, quem chama (`lib/routing/worker.ts`, com o client admin). `create or replace` preserva o ACL, e o
-- `revoke`/`grant` repetidos aqui tornam o resultado independente do que a 0228 deixou num clone.
create or replace function public.fn_routing_unassigned_notice(p_org uuid,p_conversation uuid,p_reason text)
returns void language plpgsql security definer set search_path=public as $$
begin
 if not exists(select 1 from public.conversations where organization_id=p_org and id=p_conversation and assigned_to_user_id is null
  and status in('open','pending','claimed','ai_handling')) then return;end if;
 insert into public.agent_inbox_items(organization_id,kind,severity,title,body,ref_kind,ref_id,conversation_id)
 values(p_org,'routing_unassigned','warn','Uma conversa aguarda um responsável',
  case when p_reason='invalid_channel' then 'Confira o canal de origem desta conversa nas Conexões.'
   else 'Confira os responsáveis do canal em Configurações → Atendimento e a disponibilidade da equipe. A distribuição continuará tentando.' end,
  'conversation',p_conversation,p_conversation)
 on conflict(organization_id,ref_id,kind) where kind='routing_unassigned'
 do update set status='open',body=excluded.body,conversation_id=excluded.conversation_id;
end;
$$;
revoke all on function public.fn_routing_unassigned_notice(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.fn_routing_unassigned_notice(uuid,uuid,text) to service_role;
