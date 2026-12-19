#!/usr/bin/env bash
# Mede o custo do painel de supervisão e da caixa de entrada EM VOLUME, sob a RLS, com a matriz do piloto
# (duas unidades; gerente de UMA delas), com o interruptor de acesso por unidade DESLIGADO e LIGADO.
#
# Pré-requisito da T1 do painel (#72). Decisão do Sciuba de 2026-12-15 (comentário 7745424817): "meça o painel (atual ×
# variante) com o interruptor ligado e a matriz do piloto, 2 unidades e gerente de uma delas, com o P1b (#337) aplicado, em
# 5.000 e 12.000 conversas [...] A caixa de entrada entra nesta medição, com o mesmo script e as mesmas condições, nos dois
# estados do interruptor."
#
# ## O que faz
# Para cada volume, numa ÚNICA transação que termina em ROLLBACK (nada fica gravado):
#   1. aplica, dentro da transação, as migrations de que a medida depende (a 0273 e a 0274 do P1b);
#   2. semeia uma organização sintética com a matriz do piloto: 2 unidades (A e B), 1 departamento e 1 funil por unidade,
#      1 gerente (gerente SÓ da unidade A) e AGENTES agentes (metade em cada departamento), N contatos, N conversas
#      (metade por departamento), 1 negócio por contato (no funil da unidade do contato), MSGS mensagens por conversa;
#   3. para cada estado do interruptor (`INTERRUPTOR`: desligado, ligado) e para cada variante do painel (`PAINEL`:
#      `atual` = o corpo que está no banco ao começar; `leftjoin` = scripts/medir-painel-variante-left-join.sql), mede
#      REPS vezes:
#        - como GERENTE da unidade A: `fn_painel_supervisao(org, false)`;
#        - como GERENTE e como AGENTE: os seis pedidos da caixa de entrada (os cinco contadores de
#          `app/api/v1/conversations/counts/route.ts` — fila, automatico, mine, attending, all — e a primeira página da lista);
#          a caixa é medida como está (`caixa-atual`) e com a forma por `left join` (`caixa-leftjoin`), para dizer quanto da
#          correção valeria também ali;
#   4. mede as contagens de `conversations` e `messages` como superusuário (sem RLS): o piso do custo de varrer.
# Cada medida roda como `authenticated` com os claims do usuário e `statement_timeout = LIMITE` (8 s, o limite real do papel).
# `LIMITE=0` desliga, para ver o tempo real do que passa de 8 s. Estourar sai como TIMEOUT, nunca como número parcial.
#
# ## Uso
#   bash scripts/medir-painel-em-volume.sh                          # 5 000 e 12 000, dois estados, duas variantes
#   VOLUMES="300" bash scripts/medir-painel-em-volume.sh            # fumaça, em segundos
#   VOLUMES="10000" LIMITE=0 INTERRUPTOR=ligado bash scripts/...    # o número do meio, sem teto
#   P1B_SQL=/caminho/0274.sql bash scripts/...                      # enquanto o #337 não está nesta branch
#   CONTAINER=nome REPS=5 MSGS=20 AGENTES=40 bash scripts/...
#
# ## Onde roda
# Contra um Postgres que JÁ tem o baseline aplicado (o container `supabase_db_deskcomm-fresh` por padrão; NUNCA o
# `deskcomm-crm`, que é o banco de desenvolvimento de outra pessoa). Não sobe container, não aplica baseline. Como tudo é
# ROLLBACK, o único rastro são tuplas mortas que o autovacuum recolhe.
#
# ## O que NÃO é
# Não é gate de CI nem prova de produção. O hardware é o seu (Postgres 15 no Docker/Windows): os números valem para comparar
# variantes, volumes e estados do interruptor neste mesmo ambiente; uma VPS pequena pode ser mais lenta. MSGS (mensagens por
# conversa) e a divisão meio a meio entre as unidades são palpites declarados: troque pelos da instalação que importa.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CONTAINER="${CONTAINER:-supabase_db_deskcomm-fresh}"
VOLUMES="${VOLUMES:-5000 12000}"
INTERRUPTOR="${INTERRUPTOR:-desligado ligado}"
PAINEL="${PAINEL:-atual leftjoin}"
REPS="${REPS:-3}"
LIMITE="${LIMITE:-8s}"
MSGS="${MSGS:-10}"
AGENTES="${AGENTES:-20}"
SAIDA="${TMPDIR:-/tmp}"

achar() { ls "$ROOT"/supabase/migrations/*"_$1_"*.sql 2>/dev/null | head -1 || true; }
M0273="${M0273_SQL:-$(achar 0273)}"
P1B="${P1B_SQL:-$(achar 0274)}"
M0281="${M0281_SQL:-$(achar 0281)}"
VARIANTE_PAINEL="$ROOT/scripts/medir-painel-variante-left-join.sql"

case "$CONTAINER" in
  *deskcomm-crm*) echo "FATAL: $CONTAINER é o banco de desenvolvimento de outra pessoa. Use o deskcomm-fresh." >&2; exit 2 ;;
esac
[ -n "$M0273" ] && [ -f "$M0273" ] || { echo "FATAL: não achei a migration 0273 (fn_user_role_in_org); defina M0273_SQL" >&2; exit 2; }
[ -n "$P1B" ] && [ -f "$P1B" ] || { echo "FATAL: não achei a migration 0274 (P1b, #337); defina P1B_SQL=/caminho/0274.sql" >&2; exit 2; }
[ -f "$VARIANTE_PAINEL" ] || { echo "FATAL: não achei $VARIANTE_PAINEL" >&2; exit 2; }
docker exec "$CONTAINER" psql -U postgres -d postgres -tAc "select 1" >/dev/null 2>&1 \
  || { echo "FATAL: não consegui falar com o Postgres do container $CONTAINER" >&2; exit 2; }

# O corpo ATUAL do painel, lido do banco antes de qualquer variante: é o que `atual` restaura a cada estado do interruptor.
CORPO_ATUAL="$(docker exec "$CONTAINER" psql -U postgres -d postgres -tAc \
  "select pg_get_functiondef('public.fn_painel_supervisao(uuid,boolean)'::regprocedure)")" \
  || { echo "FATAL: fn_painel_supervisao não existe neste banco (a 0271 precisa estar no baseline)" >&2; exit 2; }
CORPO_ATUAL="$CORPO_ATUAL;"

ORG="7a7a0000-0000-4000-8000-000000000001"
SESSAO="7a7a0000-0000-4000-8000-000000000002"
UNIT_A="7a7a0000-0000-4000-8000-0000000000a1"; UNIT_B="7a7a0000-0000-4000-8000-0000000000b1"
DEP_A="7a7a0000-0000-4000-8000-0000000000a2";  DEP_B="7a7a0000-0000-4000-8000-0000000000b2"
PIPE_A="7a7a0000-0000-4000-8000-0000000000a3"; PIPE_B="7a7a0000-0000-4000-8000-0000000000b3"
STG_A="7a7a0000-0000-4000-8000-0000000000a4";  STG_B="7a7a0000-0000-4000-8000-0000000000b4"
GERENTE="7a7a1111-0000-4000-8000-000000000001"   # gerente da unidade A
AGENTE="7a7a1111-0000-4000-8000-000000000006"    # agente do departamento A (g par = A) e dono de conversas (a aba "mine" não fica vazia)

# Uma medida. $1 volume, $2 estado, $3 variante, $4 rótulo, $5 SQL. Uma instrução DO por repetição: o statement_timeout vale
# por instrução de topo, e três repetições na mesma DO somariam os tempos contra um único limite.
medir() {
  local i
  for i in $(seq 1 "$REPS"); do
    cat <<SQL
do \$m\$ declare t0 timestamptz := clock_timestamp(); begin
  begin
    execute \$q\$$5\$q\$;
    raise notice 'MEDIDA|$1|$2|$3|$4|%', round(extract(epoch from clock_timestamp() - t0)::numeric * 1000);
  exception when query_canceled then
    raise notice 'MEDIDA|$1|$2|$3|$4|TIMEOUT';
  end;
end \$m\$;
SQL
  done
}

como() {  # $1 usuário
  cat <<SQL
set local role authenticated;
set local statement_timeout = '$LIMITE';
select set_config('request.jwt.claims', '{"sub":"$1"}', true);
SQL
}
# Quantas conversas cada um VÊ: prova que o interruptor mudou o alcance (medir sobre zero linhas não prova nada).
visiveis() {  # $1 volume, $2 estado, $3 quem, $4 id
  como "$4"
  cat <<SQL
do \$v\$ declare n bigint; begin
  select count(*) into n from public.conversations where organization_id = '$ORG';
  raise notice 'VISIVEL|$1|$2|$3|%', n;
end \$v\$;
SQL
  volta
}
volta() { printf 'reset statement_timeout;\nreset role;\n'; }

# Os seis pedidos da caixa de entrada. $1 volume, $2 estado, $3 variante (caixa-atual | caixa-leftjoin), $4 quem, $5 o id.
caixa() {
  local vol="$1" est="$2" var="$3" quem="$4" id="$5" de cmd terminais="('closed','archived')"
  if [ "$var" = "caixa-leftjoin" ]; then
    de="public.conversations c left join public.contacts ct on ct.id = c.contact_id"
    cmd="public.fn_comando_da_conversa(c.status, c.assigned_to_user_id, c.bot_silenced_until, coalesce(ct.force_human,false), coalesce(ct.is_blocked,false), now())"
  else
    de="public.conversations c"
    cmd="public.comando_da_conversa(c)"
  fi
  como "$id"
  medir "$vol" "$est" "$var" "$quem fila"       "select count(*) from $de where c.organization_id = '$ORG' and $cmd in ('aguardando')"
  medir "$vol" "$est" "$var" "$quem automatico" "select count(*) from $de where c.organization_id = '$ORG' and $cmd = 'automatico'"
  medir "$vol" "$est" "$var" "$quem mine"       "select count(*) from $de where c.organization_id = '$ORG' and c.assigned_to_user_id = '$id' and c.status not in $terminais"
  medir "$vol" "$est" "$var" "$quem attending"  "select count(*) from $de where c.organization_id = '$ORG' and $cmd = 'humano' and c.status not in $terminais"
  medir "$vol" "$est" "$var" "$quem all"        "select count(*) from $de where c.organization_id = '$ORG'"
  medir "$vol" "$est" "$var" "$quem lista(50)"  "select c.id, c.status, c.last_message_at, $cmd as comando from $de where c.organization_id = '$ORG' order by c.last_message_at desc nulls last, c.id desc limit 50"
  volta
}

semear() {
  local vol="$1"
  cat <<SQL
insert into public.organizations (id, slug, legal_name, display_name, timezone)
  values ('$ORG', 'medida-volume', 'Medida em volume', 'Medida em volume', 'America/Sao_Paulo');

-- Um gerente (g = 1) e $AGENTES agentes (g = 2 ..). Agente par = departamento A; ímpar = departamento B.
insert into auth.users (id, email)
  select ('7a7a1111-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'medida-' || g || '@invariant.test'
  from generate_series(1, 1 + $AGENTES) g;
insert into public.user_organizations (user_id, organization_id, role, accepted_at)
  select ('7a7a1111-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, '$ORG',
         case when g = 1 then 'manager' else 'agent' end, now()
  from generate_series(1, 1 + $AGENTES) g;
insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
  values ('$SESSAO', '$ORG', 'medida-volume', '\\x00'::bytea);

-- A MATRIZ DO PILOTO: duas unidades, um departamento e um funil em cada; o gerente é gerente só da unidade A.
insert into public.organization_units (id, organization_id, name) values ('$UNIT_A', '$ORG', 'A'), ('$UNIT_B', '$ORG', 'B');
insert into public.departments (id, organization_id, name, unit_id) values
  ('$DEP_A', '$ORG', 'DA', '$UNIT_A'), ('$DEP_B', '$ORG', 'DB', '$UNIT_B');
insert into public.manager_units (organization_id, unit_id, user_id) values ('$ORG', '$UNIT_A', '$GERENTE');
insert into public.department_members (organization_id, department_id, user_id)
  select '$ORG', case when g % 2 = 0 then '$DEP_A'::uuid else '$DEP_B'::uuid end,
         ('7a7a1111-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid
  from generate_series(2, 1 + $AGENTES) g;
insert into public.crm_pipelines (id, organization_id, name, slug, department_id) values
  ('$PIPE_A', '$ORG', 'Funil A', 'medida-a', '$DEP_A'), ('$PIPE_B', '$ORG', 'Funil B', 'medida-b', '$DEP_B');
insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
  ('$STG_A', '$ORG', '$PIPE_A', 'Novo', 'novo', 1), ('$STG_B', '$ORG', '$PIPE_B', 'Novo', 'novo', 1);
insert into public.user_pipeline_access (organization_id, pipeline_id, user_id)
  select '$ORG', case when g % 2 = 0 then '$PIPE_A'::uuid else '$PIPE_B'::uuid end,
         ('7a7a1111-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid
  from generate_series(2, 1 + $AGENTES) g;

-- $vol contatos e conversas. Mistura: 30% sem dono, 30% com dono (claimed), 30% finalizadas, 10% arquivadas;
-- 20% mudaram de status hoje (a proporção medida no #333: 606 de 3 000). Par = unidade A; ímpar = unidade B.
-- 10% dos contatos com force_human e 10% bloqueados, para a regra do comando não ser medida só sobre zeros.
insert into public.contacts (id, organization_id, display_name, force_human, is_blocked)
  select md5('ct' || g)::uuid, '$ORG', 'Contato ' || g, g % 10 = 6, g % 10 = 7 from generate_series(1, $vol) g;
insert into public.crm_leads (organization_id, pipeline_id, stage_id, title, contact_id)
  select '$ORG', case when g % 2 = 0 then '$PIPE_A'::uuid else '$PIPE_B'::uuid end,
         case when g % 2 = 0 then '$STG_A'::uuid else '$STG_B'::uuid end, 'Negócio ' || g, md5('ct' || g)::uuid
  from generate_series(1, $vol) g;
insert into public.conversations
  (id, organization_id, contact_id, channel_session_id, channel, status, status_changed_at, last_message_at, assigned_to_user_id, department_id)
  select md5('cv' || g)::uuid, '$ORG', md5('ct' || g)::uuid, '$SESSAO', 'whatsapp',
         case g % 10 when 0 then 'archived' when 1 then 'closed' when 2 then 'closed' when 3 then 'claimed'
                     when 4 then 'claimed' when 5 then 'claimed' else 'open' end,
         case when g % 5 = 0 then now() - ((g % 600) || ' seconds')::interval else now() - interval '3 days' end,
         now() - ((g % 100000) || ' seconds')::interval,
         case when g % 10 in (3, 4, 5) then ('7a7a1111-0000-4000-8000-' || lpad((2 + g % $AGENTES)::text, 12, '0'))::uuid end,
         case when g % 2 = 0 then '$DEP_A'::uuid else '$DEP_B'::uuid end
  from generate_series(1, $vol) g;

-- As sessões de atendimento (demandas) NÃO são semeadas à mão: o gatilho de mensagens abre uma com aberta_em = sent_at quando
-- a conversa não tem uma. Só as conversas com g % 5 = 0 (20%) têm mensagens de hoje (ver o histórico do #333/#72).
insert into public.messages
  (organization_id, conversation_id, channel_session_id, contact_id, type, direction, status, sent_via, sent_at, body, sent_by_user_id)
  select '$ORG', md5('cv' || g)::uuid, '$SESSAO', md5('ct' || g)::uuid, 'text',
         case when m % 2 = 0 then 'outbound' else 'inbound' end, 'sent',
         case when m % 4 = 0 then 'user' when m % 2 = 0 then 'ai' else 'external_device' end,
         case when g % 5 = 0 then now() - ((m * 7 + g % 600) || ' seconds')::interval else now() - interval '3 days' - (m * 7 || ' minutes')::interval end, 'mensagem ' || m,
         case when m % 4 = 0 then ('7a7a1111-0000-4000-8000-' || lpad((2 + g % $AGENTES)::text, 12, '0'))::uuid end
  from generate_series(1, $vol) g, generate_series(1, $MSGS) m;

analyze public.conversations, public.contacts, public.crm_leads, public.messages, public.demandas, public.demanda_conversas;
SQL
}

for VOL in $VOLUMES; do
  echo "==> volume $VOL conversas ($((VOL * MSGS)) mensagens), interruptor: $INTERRUPTOR, painel: $PAINEL, $REPS repetições"
  {
    echo "begin;"
    cat "$M0273"; cat "$P1B"
    semear "$VOL"
    # Piso: as mesmas contagens sem RLS.
    medir "$VOL" "-" "sem-rls" "conversations count" "select count(*) from public.conversations where organization_id = '$ORG'"
    medir "$VOL" "-" "sem-rls" "messages count"      "select count(*) from public.messages where organization_id = '$ORG'"
    for EST in $INTERRUPTOR; do
      case "$EST" in
        ligado)    echo "update public.organizations set settings = jsonb_set(coalesce(settings,'{}'::jsonb), '{unit_access}', '{\"enabled\": true}'::jsonb) || '{\"department_isolation\": {\"enabled\": true}}'::jsonb where id = '$ORG';" ;;
        desligado) echo "update public.organizations set settings = coalesce(settings,'{}'::jsonb) - 'unit_access' where id = '$ORG';" ;;
        *) echo "FATAL: interruptor desconhecido: $EST" >&2; exit 2 ;;
      esac
      visiveis "$VOL" "$EST" gerente "$GERENTE"
      visiveis "$VOL" "$EST" agente "$AGENTE"
      for VAR in $PAINEL; do
        case "$VAR" in
          atual)    echo "$CORPO_ATUAL" ;;
          leftjoin) cat "$VARIANTE_PAINEL" ;;
          b)        [ -f "$M0281" ] || { echo "FATAL: não achei a migration 0281 (correção B)" >&2; exit 2; }; cat "$M0281" ;;
          *) echo "FATAL: variante do painel desconhecida: $VAR" >&2; exit 2 ;;
        esac
        como "$GERENTE"
        medir "$VOL" "$EST" "painel-$VAR" "gerente painel" "select public.fn_painel_supervisao('$ORG'::uuid, false)"
        volta
      done
      caixa "$VOL" "$EST" "caixa-atual"    "gerente" "$GERENTE"
      caixa "$VOL" "$EST" "caixa-leftjoin" "gerente" "$GERENTE"
      caixa "$VOL" "$EST" "caixa-atual"    "agente"  "$AGENTE"
      caixa "$VOL" "$EST" "caixa-leftjoin" "agente"  "$AGENTE"
      if [ -f "$M0281" ] && echo " $PAINEL " | grep -q " b "; then
        for QUEM in gerente agente; do
          ID="$GERENTE"; [ "$QUEM" = agente ] && ID="$AGENTE"
          como "$ID"
          medir "$VOL" "$EST" "caixa-b" "$QUEM contadores" "select public.fn_contadores_por_comando('$ORG'::uuid, array['aguardando'])"
          volta
        done
      fi
    done
    echo "rollback;"
  } | docker exec -i "$CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -f - 2>&1 \
    | grep -aE "MEDIDA\||VISIVEL\||ERROR|FATAL" > "$SAIDA/medida-$VOL.$$.txt" || true
  if grep -aq "ERROR\|FATAL" "$SAIDA/medida-$VOL.$$.txt"; then
    grep -a "ERROR\|FATAL" "$SAIDA/medida-$VOL.$$.txt" >&2; echo "FATAL: a semeadura ou a medida falhou" >&2; exit 1
  fi
  # Resumo: mediana e máximo por (estado, variante, medida); TIMEOUT domina.
  printf '%-10s %-15s %-22s %10s %10s\n' interruptor variante medida mediana_ms max_ms
  awk -F'|' '/MEDIDA/ { k = $3 "|" $4 "|" $5; if ($6 == "TIMEOUT") { t[k] = 1 } else { n[k]++; v[k, n[k]] = $6 + 0 }; ks[k] = 1 }
    END {
      for (k in ks) { split(k, p, "|");
        if (t[k]) { printf "%-10s %-15s %-22s %10s %10s\n", p[1], p[2], p[3], "TIMEOUT", "TIMEOUT"; continue }
        for (i = 1; i <= n[k]; i++) a[i] = v[k, i];
        for (i = 1; i <= n[k]; i++) for (j = i + 1; j <= n[k]; j++) if (a[j] < a[i]) { x = a[i]; a[i] = a[j]; a[j] = x }
        printf "%-10s %-15s %-22s %10d %10d\n", p[1], p[2], p[3], a[int((n[k] + 1) / 2)], a[n[k]] } }' \
    "$SAIDA/medida-$VOL.$$.txt" | sort
  echo "conversas que cada um VÊ (de $VOL):"
  grep -a "VISIVEL|" "$SAIDA/medida-$VOL.$$.txt" | awk -F'|' '{ printf "  %-10s %-10s %s\n", $3, $4, $5 }'
  rm -f "$SAIDA/medida-$VOL.$$.txt"
done
