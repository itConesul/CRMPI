-- ---- caixa de entrada: contadores por comando numa passada, sem ler `contacts` por conversa (migration 0275) ----
-- Issue #72, decisão do dono em 2026-12-15 (comentário de Sciuba: correção da caixa em PR próprio, ANTES da T1 do painel).
--
-- ## O defeito, medido
-- Os contadores de Fila, Automático e Em atendimento da caixa filtravam por `comando_da_conversa` (campo calculado do
-- PostgREST, migration 0203). Essa função lê `contacts` duas vezes POR CONVERSA, e cada leitura passa pela RLS de
-- `contacts`. Medido com a matriz do piloto (2 unidades, interruptor ligado), como agente: 9,7 a 14,7 s com 5 000
-- conversas e até 37,9 s com 12 000 — acima dos 8 s do `statement_timeout` do papel `authenticated`. Trocar a leitura por
-- um `left join` em `contacts` leva os mesmos números a 6,3 a 6,7 s e 15,5 a 21 s (interruptor ligado) e a 1,9 a 2,1 s
-- (desligado), com o MESMO resultado.
--
-- ## Por que uma função nova
-- O filtro `?comando_da_conversa=in.(...)` do PostgREST não aceita `join`: a única forma de a rota contar com o `left join`
-- é um RPC. Esta função só LÊ, é `SECURITY INVOKER` (o alcance de quem chama continua vindo da RLS de `conversations` e de
-- `contacts`) e `p_org` filtra a organização explicitamente por cima. Nenhuma tabela, coluna, índice, política ou
-- publicação muda. A lista de conversas e `comando_da_conversa(c)` ficam como estão: só os contadores pagavam o custo.
--
-- ## Duas decisões que não são óbvias
-- 1. A REGRA do comando continua sendo `fn_comando_da_conversa` (a função pura que `comando-da-conversa-espelha-o-ts.test.ts`
--    prende ao TypeScript). Nada é reimplementado aqui.
-- 2. O CONJUNTO de comandos da Fila chega por parâmetro (`p_comandos_fila`), não é decidido aqui: quem sabe se a organização
--    tem automático de pé é a rota, que resolve com `comandosDaFila` (`lib/inbox/comando-da-conversa.ts`). A função não
--    ganha uma segunda cópia dessa regra.
-- O `coalesce(..., false)` é cinto de segurança: contato INVISÍVEL a quem chama contaria como "sem trava", que é o comportamento
-- de `comando_da_conversa(c)` hoje. Medido, ele é inalcançável: `fn_can_view_contact` libera o contato quando a pessoa vê QUALQUER
-- conversa dele, pela mesma regra de `conversations_select`, e `conversations.contact_id` é NOT NULL. Quem vê a conversa vê o
-- contato, com o interruptor de unidades ligado ou desligado (provado em tests/invariants/contadores-por-comando.test.ts).
--
-- Devolve: { fila, automatico, attending }. `attending` exclui os terminais (`closed`, `archived`), como a aba.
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
             coalesce(ct.force_human, false),
             coalesce(ct.is_blocked, false),
             now()
           ) as comando
      from public.conversations c
      left join public.contacts ct on ct.id = c.contact_id
     where c.organization_id = p_org
  )
  select jsonb_build_object(
    'fila',       count(*) filter (where comando = any (coalesce(p_comandos_fila, '{}'::text[]))),
    'automatico', count(*) filter (where comando = 'automatico'),
    'attending',  count(*) filter (where comando = 'humano' and status not in ('closed', 'archived'))
  )
  from conv;
$fn$;

comment on function public.fn_contadores_por_comando(uuid, text[]) is
  'Contadores da caixa por comando (Fila, Automático, Em atendimento) numa passada, com left join em contacts. SECURITY INVOKER: o alcance vem da RLS de quem chama. Mesmo resultado de contar por comando_da_conversa(c), sem ler contacts por conversa.';

-- As DUAS origens de EXECUTE (A: grant direto a anon do ALTER DEFAULT PRIVILEGES; B: PUBLIC do próprio Postgres).
revoke execute on function public.fn_contadores_por_comando(uuid, text[]) from public, anon;
grant  execute on function public.fn_contadores_por_comando(uuid, text[]) to authenticated, service_role;

notify pgrst, 'reload schema';
