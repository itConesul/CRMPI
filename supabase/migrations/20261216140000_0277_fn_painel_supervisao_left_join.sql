-- ---- painel de supervisão: o comando da conversa por `left join`, sem ler `contacts` por conversa (migration 0277) ----
-- Issue #72, decisão do dono em 2026-12-15 (proposta do `left join` em `fn_painel_supervisao`, aprovada com a ressalva de
-- medir com o interruptor de acesso por unidade ligado) e 2026-12-15 21:17 (volume provisório; a correção da caixa, que é a
-- 0275, vem ANTES da T1). Só muda o CORPO de uma função que já existe (0271): mesma assinatura, mesmo retorno, mesmo grant.
-- Nenhuma tabela, coluna, índice, constraint, política ou publicação muda. Idempotente (`create or replace`).
--
-- ## O defeito, medido
-- A CTE `conv` chamava `comando_da_conversa(c)` por conversa. Essa função lê `contacts` duas vezes POR LINHA (o contato é
-- procurado para `force_human` e de novo para `is_blocked`), e cada leitura passa pela RLS de `contacts`. Com o interruptor de
-- unidades LIGADO e a matriz do piloto (2 unidades, gerente de UMA delas, P1b aplicado), medido em Postgres 15 no Docker:
--   5 000 conversas:   painel atual 10,8 s  →  com `left join` 7,3 s   (interruptor desligado: 3,0 s)
--   12 000 conversas:  painel atual 25,4 s  →  com `left join` 20,1 s  (interruptor desligado: 6,2 s)
-- O limite real do papel `authenticated` é `statement_timeout = 8 s`. A troca NÃO elimina o custo (a política de `contacts`
-- ainda pesa com o interruptor ligado: segunda frente da #332, que o dono mandou investigar antes de qualquer migration
-- nova); ela tira o que é medidamente evitável. Por isso o volume declarado em `05-revisao.md` é provisório: até 5 000 conversas
-- com o interruptor ligado e até 12 000 com ele desligado, e acima disso o painel erra à vista, nunca com número parcial.
--
-- ## O que NÃO muda
-- - A REGRA do comando continua sendo `fn_comando_da_conversa`, a função pura que `comando-da-conversa-espelha-o-ts.test.ts`
--   prende ao TypeScript. Nada é reimplementado aqui. `comando_da_conversa(c)` (o campo calculado do PostgREST) segue como
--   está para a lista; só este painel deixou de pagar o custo por linha.
-- - `security invoker`, de propósito: o ALCANCE de quem chama vem da RLS (`conversations_select`, as políticas restritivas de
--   `demandas`/`demanda_conversas` e a de `user_organizations`), e `p_org` filtra a organização explicitamente por cima.
-- - O `coalesce(ct.*, false)` é cinto de segurança: contato INVISÍVEL a quem chama contaria como "sem trava", que é o
--   comportamento de `comando_da_conversa(c)` hoje (e o que `05-revisao.md` registra). Medido, ele é inalcançável hoje:
--   `fn_can_view_contact` libera o contato quando a pessoa vê QUALQUER conversa dele, e `conversations.contact_id` é NOT NULL.
--   `tests/invariants/painel-supervisao-left-join.test.ts` prende a equivalência com o corpo antigo, por papel, nos dois estados
--   do interruptor, e reprova se uma regra futura separar as duas visibilidades.
--
-- O que ela devolve, os critérios e o fuso são os da 0271 (ver o cabeçalho de `20261214120000_0271_fn_painel_supervisao.sql`).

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
             coalesce(ct.force_human, false),
             coalesce(ct.is_blocked, false),
             now()
           ) as comando
      from public.conversations c
      left join public.contacts ct on ct.id = c.contact_id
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
  'Painel de supervisão (spec 72b): contadores da fila, em atendimento e finalizados hoje; TME por sessão; tabela por operador. SECURITY INVOKER: o alcance vem da RLS de quem chama. O comando da conversa sai de um left join em contacts + fn_comando_da_conversa (migration 0277), sem ler contacts por conversa.';

-- As DUAS origens de EXECUTE (A: grant direto a anon do ALTER DEFAULT PRIVILEGES; B: PUBLIC do próprio Postgres).
revoke execute on function public.fn_painel_supervisao(uuid, boolean) from public, anon;
grant  execute on function public.fn_painel_supervisao(uuid, boolean) to authenticated, service_role;

notify pgrst, 'reload schema';
