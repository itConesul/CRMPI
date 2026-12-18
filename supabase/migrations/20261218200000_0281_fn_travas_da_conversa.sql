-- ---- correção B: as travas do contato lidas por id da conversa, sem a RLS de `contacts` por linha (migration 0281) ----
-- Issue #72, decisão do dono em 2026-12-18 (comentário de Sciuba, item 1 e aprovação explícita da migration): PR próprio; a função
-- recebe o ID DA CONVERSA, verifica o alcance de quem chama ANTES de ler e devolve só `force_human` e `is_blocked`.
--
-- ## O defeito, medido (comentário de 2026-12-16 na #72)
-- Com o interruptor de unidades ligado, o custo que sobra no painel e na caixa é `fn_can_view_contact` (a política de `contacts`):
-- 1,25 ms por chamada, soma de chamadas aninhadas (`fn_can_view_lead`/`fn_can_view_conversation` por negócio e por conversa do
-- contato). Lido por `left join`, ele ainda passa pela política por linha. Medido com 5 000 conversas e o interruptor ligado, como
-- agente: caixa 6,1 s → 0,9 s com uma leitura das duas travas sem a política de `contacts`.
--
-- ## O desenho
-- `fn_travas_da_conversa(p_conversation_id)` é `SECURITY DEFINER` (lê `contacts` sem a política) e por isso o alcance é checado
-- NO CORPO: a conversa precisa passar por `fn_can_view_conversation`, a MESMA regra de `conversations_select`. Quem não vê a
-- conversa recebe ZERO linhas (nunca `false`/`false`, que seria um dado). Não há parâmetro de organização, de contato nem de
-- usuário: o único seletor é o id de uma conversa que a pessoa já enxerga. Só devolve duas colunas booleanas, nenhuma identifica o
-- contato. `search_path` fixo, as DUAS origens de EXECUTE revogadas, e `service_role` sem sessão de usuário não recebe nada
-- (`auth.uid()` nulo: `fn_can_view_conversation` responde falso), de propósito.
-- Por que isto não abre dado: quem vê a conversa vê o contato (`fn_can_view_contact` libera o contato a quem vê QUALQUER conversa
-- dele; `conversations.contact_id` é NOT NULL), medido no #338. As duas travas de um contato cuja conversa a pessoa já vê não
-- revelam nada novo; `tests/invariants/travas-da-conversa.test.ts` prova o recorte por papel e que a conversa invisível não vaza.
--
-- ## O que muda nas duas funções que a usam
-- Só o CORPO de `fn_contadores_por_comando` (0275) e de `fn_painel_supervisao` (0277): o `left join public.contacts` vira
-- `left join lateral public.fn_travas_da_conversa(c.id)`. Mesma assinatura, mesmo retorno, mesmo grant, ainda `SECURITY INVOKER`.
-- Nenhuma tabela, coluna, índice, política ou publicação muda. Idempotente (`create or replace`). A regra do comando segue sendo
-- `fn_comando_da_conversa`. `comando_da_conversa(c)` (a lista) fica como está.

create or replace function public.fn_travas_da_conversa(p_conversation_id uuid)
returns table (force_human boolean, is_blocked boolean)
language sql stable security definer set search_path = public as $fn$
  select ct.force_human, ct.is_blocked
    from public.conversations c
    join public.contacts ct on ct.id = c.contact_id and ct.organization_id = c.organization_id
   where c.id = p_conversation_id
     and public.fn_can_view_conversation(c.organization_id, c.assigned_to_user_id, c.department_id);
$fn$;

comment on function public.fn_travas_da_conversa(uuid) is
  'force_human e is_blocked do contato de UMA conversa, só se quem chama enxerga a conversa (mesma regra de conversations_select). SECURITY DEFINER para não pagar a política de contacts por linha; sem linha quando a conversa é invisível. Migration 0281 (correção B, #72).';

revoke execute on function public.fn_travas_da_conversa(uuid) from public, anon;
grant  execute on function public.fn_travas_da_conversa(uuid) to authenticated, service_role;

create or replace function public.fn_contadores_por_comando(
  p_org uuid,
  p_comandos_fila text[]
) returns jsonb
language sql
stable
set search_path = public
as $fn$
  with conv as (
    select c.status,
           public.fn_comando_da_conversa(
             c.status,
             c.assigned_to_user_id,
             c.bot_silenced_until,
             coalesce(tv.force_human, false),
             coalesce(tv.is_blocked, false),
             now()
           ) as comando
      from public.conversations c
      left join lateral public.fn_travas_da_conversa(c.id) tv on true
     where c.organization_id = p_org
  )
  select jsonb_build_object(
    'fila',       count(*) filter (where comando = any (coalesce(p_comandos_fila, '{}'::text[]))),
    'automatico', count(*) filter (where comando = 'automatico'),
    'attending',  count(*) filter (where comando = 'humano' and status not in ('closed', 'archived'))
  )
  from conv;
$fn$;

create or replace function public.fn_painel_supervisao(
  p_org                     uuid,
  p_fila_inclui_automatico  boolean default false
) returns jsonb
language sql stable security invoker set search_path = public as $$
  with
  dia as (
    select (date_trunc('day', now() at time zone coalesce(o.timezone, 'America/Sao_Paulo'))
              at time zone coalesce(o.timezone, 'America/Sao_Paulo')) as inicio
      from public.organizations o
     where o.id = p_org
  ),
  -- O comando é calculado UMA vez por conversa, e o contato vem num `left join`, não numa leitura por linha dentro do campo
  -- calculado `comando_da_conversa`. Só entram as conversas que alguma contagem pode usar: as não arquivadas, e as finalizadas só se
  -- foram hoje (uma conversa `closed` de ontem não conta em nada).
  conv as (
    select c.id,
           c.status,
           c.status_changed_at,
           c.assigned_to_user_id,
           public.fn_comando_da_conversa(
             c.status,
             c.assigned_to_user_id,
             c.bot_silenced_until,
             coalesce(tv.force_human, false),
             coalesce(tv.is_blocked, false),
             now()
           ) as comando
      from public.conversations c
      left join lateral public.fn_travas_da_conversa(c.id) tv on true
     where c.organization_id = p_org
       and c.status <> 'archived'
       and (c.status <> 'closed' or c.status_changed_at >= (select inicio from dia))
  ),
  sessao as (
    -- Uma linha por (sessão, conversa da sessão) aberta hoje, com a primeira resposta de pessoa dentro da janela.
    select d.id as demanda_id,
           d.aberta_em,
           r.sent_at as respondeu_em,
           r.sent_by_user_id as operador
      from public.demandas d
      join public.demanda_conversas dc on dc.demanda_id = d.id and dc.organization_id = d.organization_id
      cross join lateral (
        select m.sent_at, m.sent_by_user_id
          from public.messages m
         where m.conversation_id = dc.conversation_id
           and m.direction = 'outbound'
           and m.sent_by_user_id is not null
           and m.sent_at >= d.aberta_em
           and m.sent_at < coalesce((
                 select min(d2.aberta_em)
                   from public.demanda_conversas dc2
                   join public.demandas d2 on d2.id = dc2.demanda_id and d2.organization_id = dc2.organization_id
                  where dc2.conversation_id = dc.conversation_id
                    and dc2.organization_id = p_org
                    and d2.aberta_em > d.aberta_em
               ), 'infinity'::timestamptz)
         order by m.sent_at
         limit 1
      ) r
     where d.organization_id = p_org
       and d.aberta_em >= (select inicio from dia)
  ),
  tme as (
    -- Uma linha por sessão: a resposta mais cedo entre as conversas dela.
    select distinct on (demanda_id)
           demanda_id, operador, extract(epoch from (respondeu_em - aberta_em)) as segundos
      from sessao
     order by demanda_id, respondeu_em
  ),
  por_operador as (
    select operador,
           avg(segundos)  as medio,
           count(*)       as sessoes
      from tme
     group by operador
  ),
  membros as (
    select m.user_id,
           coalesce(av.is_available, false) as online,
           (select count(*) from conv c
             where c.assigned_to_user_id = m.user_id
               and c.comando = 'humano'
               and c.status not in ('closed', 'archived')) as chats
      from public.user_organizations m
      left join public.attendant_availability av
             on av.organization_id = m.organization_id and av.user_id = m.user_id
     where m.organization_id = p_org
       and m.revoked_at is null
       and m.role in ('agent', 'manager', 'admin')
  )
  select jsonb_build_object(
    'na_fila', (select count(*) from conv c
                 where c.comando = any (case when p_fila_inclui_automatico
                                             then array['aguardando', 'automatico']
                                             else array['aguardando'] end)),
    'em_atendimento', (select count(*) from conv c
                        where c.comando = 'humano' and c.status not in ('closed', 'archived')),
    'finalizados_hoje', (select count(*) from conv c
                          where c.status in ('closed', 'resolved')
                            and c.status_changed_at >= (select inicio from dia)),
    'tme_medio_segundos', (select round(avg(segundos)::numeric, 1) from tme),
    'sessoes_com_resposta', (select count(*) from tme),
    'operadores', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', mb.user_id,
               'online', mb.online,
               'chats_abertos', mb.chats,
               'tme_medio_segundos', round(po.medio::numeric, 1),
               'sessoes_com_resposta', coalesce(po.sessoes, 0)
             ) order by mb.online desc, mb.chats desc, mb.user_id)
        from membros mb
        left join por_operador po on po.operador = mb.user_id
    ), '[]'::jsonb)
  );
$$;

comment on function public.fn_contadores_por_comando(uuid, text[]) is
  'Contadores da caixa por comando (Fila, Automático, Em atendimento) numa passada. SECURITY INVOKER: o alcance vem da RLS de quem chama. As travas do contato vêm de fn_travas_da_conversa (0281), sem a política de contacts por linha.';
comment on function public.fn_painel_supervisao(uuid, boolean) is
  'Painel de supervisão (spec 72b): contadores da fila, em atendimento e finalizados hoje; TME por sessão; tabela por operador. SECURITY INVOKER: o alcance vem da RLS de quem chama. As travas do contato vêm de fn_travas_da_conversa (0281), sem a política de contacts por linha.';

notify pgrst, 'reload schema';
