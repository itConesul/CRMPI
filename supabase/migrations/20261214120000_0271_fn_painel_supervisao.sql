-- ---- painel de supervisão ao vivo: a função de leitura (migration 0271) ----
-- Spec docs/specs/sdd/72b-painel-de-supervisao/ (T0), decisão do dono do produto na #72 em 2026-12-14
-- (Q-7, Opção A: uma função de leitura, sem tabela, coluna nem índice; Q-1 a Q-6 e Q-8 como a spec propôs).
-- Só ADICIONA uma função; nenhuma tabela, coluna, índice, constraint, RLS ou publicação muda. Idempotente.
--
-- `security invoker`, de propósito: o ALCANCE de quem chama vem da RLS (`conversations_select`, as políticas
-- restritivas de `demandas`/`demanda_conversas` e a de `user_organizations`), e `p_org` filtra a organização
-- explicitamente por cima, como manda a doutrina. A rota chama com o cliente do usuário, nunca com o admin.
--
-- O que ela devolve (mesmos critérios das abas da caixa de entrada):
--   na_fila          `comando_da_conversa` em ('aguardando') — ou também 'automatico' quando
--                    `p_fila_inclui_automatico` (a organização não tem agente automático no ar). Quem resolve esse fato
--                    é a rota (`orgTemAutomatico`); a função não reimplementa a regra (`comandosDaFila`).
--   em_atendimento   `comando_da_conversa = 'humano'` e status fora de ('closed','archived')
--   finalizados_hoje status ('closed','resolved') com `status_changed_at` de hoje, no fuso da organização
--   TME              por SESSÃO (`demandas`): da abertura (`aberta_em`) até a primeira resposta de PESSOA
--                    (`sent_by_user_id is not null`) dada na conversa dessa sessão, limitada pela abertura da sessão
--                    seguinte da mesma conversa (a resposta humana não carrega `demanda_id`; sem o limite, a resposta
--                    de amanhã contaria na sessão sem resposta de hoje). Média das sessões abertas hoje com resposta.
--   operadores       toda pessoa `agent`+ da organização (inclusive sem conversa): online, chats abertos, TME.
-- "Hoje" é o dia da organização (`organizations.timezone`), lido aqui dentro: a rota não decide o fuso.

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
  -- O comando é calculado UMA vez por conversa. Só entram as que alguma contagem pode usar: as não arquivadas, e as
  -- finalizadas só se foram hoje (uma conversa `closed` de ontem não conta em nada).
  conv as (
    select c.id,
           c.status,
           c.status_changed_at,
           c.assigned_to_user_id,
           public.comando_da_conversa(c) as comando
      from public.conversations c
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

comment on function public.fn_painel_supervisao(uuid, boolean) is
  'Painel de supervisão (spec 72b): contadores da fila, em atendimento e finalizados hoje; TME por sessão; tabela por operador. SECURITY INVOKER: o alcance vem da RLS de quem chama.';

-- As DUAS origens de EXECUTE (A: grant direto a anon do ALTER DEFAULT PRIVILEGES; B: PUBLIC do próprio Postgres).
revoke execute on function public.fn_painel_supervisao(uuid, boolean) from public, anon;
grant  execute on function public.fn_painel_supervisao(uuid, boolean) to authenticated, service_role;
