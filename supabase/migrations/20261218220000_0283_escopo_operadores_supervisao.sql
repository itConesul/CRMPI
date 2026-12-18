-- 0283: operadores da supervisão seguem o alcance de unidade de quem consulta.
create or replace function public.fn_painel_supervisao(
  p_org                     uuid,
  p_fila_inclui_automatico  boolean default false
) returns jsonb
language sql stable security invoker set search_path = public as $$
  with
  acesso as (select public.fn_role_at_least(p_org, 'manager') as permitido),
  dia as (
    select (date_trunc('day', now() at time zone coalesce(o.timezone, 'America/Sao_Paulo'))
              at time zone coalesce(o.timezone, 'America/Sao_Paulo')) as inicio
      from public.organizations o
     where o.id = p_org and (select permitido from acesso)
  ),
  -- O expediente da organização e o fuso padrão. Setor sem expediente próprio cai neste (hoje nenhum setor tem o seu).
  org as (
    select o.settings -> 'business_hours' as horario,
           coalesce(o.timezone, 'America/Sao_Paulo') as fuso
      from public.organizations o
     where o.id = p_org and (select permitido from acesso)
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
     where c.organization_id = p_org and (select permitido from acesso)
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
           demanda_id, operador,
           extract(epoch from (respondeu_em - aberta_em)) as segundos,
           -- Sem expediente configurado (ou torto) a função devolve null e o TME no expediente é o corrido (falha aberta).
           coalesce(
             public.fn_segundos_no_expediente((select horario from org), aberta_em, respondeu_em, (select fuso from org)),
             extract(epoch from (respondeu_em - aberta_em))
           ) as segundos_expediente
      from sessao
     order by demanda_id, respondeu_em
  ),
  por_operador as (
    select operador,
           avg(segundos)  as medio,
           avg(segundos_expediente) as medio_expediente,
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
     where m.organization_id = p_org and (select permitido from acesso)
       and m.revoked_at is null
       and m.role in ('agent', 'manager', 'admin')
       and (
         not public.fn_unit_access_on(p_org)
         or public.fn_can_view_task(p_org, null, null, m.user_id, null)
         or exists (
           select 1
             from public.manager_units alvo
             join public.manager_units meu
               on meu.organization_id = alvo.organization_id and meu.unit_id = alvo.unit_id
            where alvo.organization_id = p_org
              and alvo.user_id = m.user_id
              and meu.user_id = auth.uid()
         )
       )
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
    'tme_expediente_medio_segundos', (select round(avg(segundos_expediente)::numeric, 1) from tme),
    -- Há expediente válido na organização? Se não, o TME no expediente É o corrido e a tela o rotula assim.
    'expediente_configurado', (
      select public.fn_segundos_no_expediente(horario, now() - interval '1 day', now(), fuso) is not null from org
    ),
    'sessoes_com_resposta', (select count(*) from tme),
    'operadores', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', mb.user_id,
               'online', mb.online,
               'chats_abertos', mb.chats,
               'tme_medio_segundos', round(po.medio::numeric, 1),
               'tme_expediente_medio_segundos', round(po.medio_expediente::numeric, 1),
               'sessoes_com_resposta', coalesce(po.sessoes, 0)
             ) order by mb.online desc, mb.chats desc, mb.user_id)
        from membros mb
        left join por_operador po on po.operador = mb.user_id
    ), '[]'::jsonb)
  );
$$;

comment on function public.fn_painel_supervisao(uuid, boolean) is
  'Painel de supervisão (spec 72b): contadores da fila, em atendimento e finalizados hoje; TME corrido e no expediente por sessão; tabela por operador. SECURITY INVOKER: o alcance vem da RLS de quem chama. As travas do contato vêm de fn_travas_da_conversa (0281); o TME no expediente de fn_segundos_no_expediente (0282).';

-- As DUAS origens de EXECUTE (A: grant direto a anon do ALTER DEFAULT PRIVILEGES; B: PUBLIC do próprio Postgres).
revoke execute on function public.fn_painel_supervisao(uuid, boolean) from public, anon;
grant  execute on function public.fn_painel_supervisao(uuid, boolean) to authenticated, service_role;

notify pgrst, 'reload schema';

        or coalesce(w ->> 'start', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        or coalesce(w ->> 'end', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  ) then
    return null;
  end if;
  if p_ate <= p_de then return 0; end if;

  v_fuso := coalesce(nullif(p_horario ->> 'timezone', ''), p_fuso_padrao, 'America/Sao_Paulo');

  -- Cada dia local entre (início - 1 dia) e o fim: a janela que vira o dia pertence ao dia em que COMEÇA.
  select range_agg(tstzrange(ini, fim)) into v_expediente
    from (
      select (d::timestamp + (w ->> 'start')::time) at time zone v_fuso as ini,
             case when (w ->> 'end')::time > (w ->> 'start')::time
                  then (d::timestamp + (w ->> 'end')::time) at time zone v_fuso
                  else (d::timestamp + interval '1 day' + (w ->> 'end')::time) at time zone v_fuso
             end as fim
        from generate_series(
               ((p_de at time zone v_fuso)::date - 1)::timestamp,
               (p_ate at time zone v_fuso)::date::timestamp,
               interval '1 day') d,
             jsonb_array_elements(p_horario -> 'windows') w
       where (w ->> 'dow')::int = extract(dow from d)::int
         and (w ->> 'start')::time <> (w ->> 'end')::time
    ) janelas;

  if v_expediente is null then return 0; end if;

  select coalesce(sum(extract(epoch from upper(r) - lower(r))), 0) into v_total
    from unnest(v_expediente * tstzmultirange(tstzrange(p_de, p_ate))) r;
  return v_total;
exception when others then
  -- Fuso desconhecido, hora torta, dow que não é número: sem expediente, e o chamador usa o corrido.
  return null;
end;
$fn$;

comment on function public.fn_segundos_no_expediente(jsonb, timestamptz, timestamptz, text) is
  'Segundos de [p_de, p_ate] que caem dentro do expediente (business_hours: { timezone, windows[{dow,start,end}] }, com virada de dia). NULL = sem expediente válido (falha aberta). Pura: não lê tabela. Migration 0282 (TME no expediente, #72).';

revoke execute on function public.fn_segundos_no_expediente(jsonb, timestamptz, timestamptz, text) from public, anon;
grant  execute on function public.fn_segundos_no_expediente(jsonb, timestamptz, timestamptz, text) to authenticated, service_role;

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
     where o.id = p_org and (select permitido from acesso)
  ),
  -- O expediente da organização e o fuso padrão. Setor sem expediente próprio cai neste (hoje nenhum setor tem o seu).
  org as (
    select o.settings -> 'business_hours' as horario,
           coalesce(o.timezone, 'America/Sao_Paulo') as fuso
      from public.organizations o
     where o.id = p_org and (select permitido from acesso)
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
           demanda_id, operador,
           extract(epoch from (respondeu_em - aberta_em)) as segundos,
           -- Sem expediente configurado (ou torto) a função devolve null e o TME no expediente é o corrido (falha aberta).
           coalesce(
             public.fn_segundos_no_expediente((select horario from org), aberta_em, respondeu_em, (select fuso from org)),
             extract(epoch from (respondeu_em - aberta_em))
           ) as segundos_expediente
      from sessao
     order by demanda_id, respondeu_em
  ),
  por_operador as (
    select operador,
           avg(segundos)  as medio,
           avg(segundos_expediente) as medio_expediente,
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
    'tme_expediente_medio_segundos', (select round(avg(segundos_expediente)::numeric, 1) from tme),
    -- Há expediente válido na organização? Se não, o TME no expediente É o corrido e a tela o rotula assim.
    'expediente_configurado', (
      select public.fn_segundos_no_expediente(horario, now() - interval '1 day', now(), fuso) is not null from org
    ),
    'sessoes_com_resposta', (select count(*) from tme),
    'operadores', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', mb.user_id,
               'online', mb.online,
               'chats_abertos', mb.chats,
               'tme_medio_segundos', round(po.medio::numeric, 1),
               'tme_expediente_medio_segundos', round(po.medio_expediente::numeric, 1),
               'sessoes_com_resposta', coalesce(po.sessoes, 0)
             ) order by mb.online desc, mb.chats desc, mb.user_id)
        from membros mb
        left join por_operador po on po.operador = mb.user_id
    ), '[]'::jsonb)
  );
$$;

comment on function public.fn_painel_supervisao(uuid, boolean) is
  'Painel de supervisão (spec 72b): contadores da fila, em atendimento e finalizados hoje; TME corrido e no expediente por sessão; tabela por operador. SECURITY INVOKER: o alcance vem da RLS de quem chama. As travas do contato vêm de fn_travas_da_conversa (0281); o TME no expediente de fn_segundos_no_expediente (0282).';

-- As DUAS origens de EXECUTE (A: grant direto a anon do ALTER DEFAULT PRIVILEGES; B: PUBLIC do próprio Postgres).
revoke execute on function public.fn_painel_supervisao(uuid, boolean) from public, anon;
grant  execute on function public.fn_painel_supervisao(uuid, boolean) to authenticated, service_role;

notify pgrst, 'reload schema';
