# 02 — Design

**Verificado em:** `87ebcf7`. Base: `../67-expediente-e-setor/02-design.md` §1 (F5, F6) e §4.3, que seguem valendo no
que esta spec não corrige.

## 1. O que existe hoje (lido no `baseline.sql`)
- `fn_can_view_conversation(org, assigned)`: sem setor; `viewer`, `manager` e `admin` veem tudo.
- Dependentes: policies `conversations_select` e `tenant_isolation_ai_reply_drafts_all`; funções `fn_appointment_stamp`,
  `fn_meet_action`, `fn_reply_action`. Reconferir: `grep -n fn_can_view_conversation supabase/baseline.sql`.
- Estrutura de setor (T4a) e `lib/visibilidade` (T3.4, espelho com o interruptor) já estão na `develop`.
- **Já fechado desde o desenho de 2026-11:** `delete` em `conversations` revogado; `messages_update/delete` e
  `conversation_notes` já herdam a conversa; `event_log`, `outbound_copies`, `ai_invocations`, `ai_router_decisions` e
  `lead_state_transitions` sem acesso de `authenticated`; escrita revogada nas tabelas do motor do agente.

**NÃO VERIFICADO:** a policy efetiva de cada tabela num banco instalado (as linhas abaixo saem da leitura do arquivo,
que tem dump e apêndices; vale o que a T0 ler em `pg_policies`); tabelas criadas depois de 2026-11-27 com texto de
conversa; outras funções `security definer` executáveis por `authenticated` que leiam ou escrevam conversa.

### Resultado da T0 (2026-12-05)
Medido em `bcd53f175`, num Postgres 15 descartável com o `baseline.sql` aplicado pelo harness (`scripts/test-db.sh`),
lendo `pg_policies`, grants, `pg_proc`, `information_schema` e a publicação do Realtime. **Não é uma instalação com
Supabase completo nem com dados.**

- Chamadores de `fn_can_view_conversation`: os cinco do §1, e nenhum outro.
- `event_log` tem a policy de leitura, mas `authenticated` não tem grant (T3.1).
- A view `calendar_google_reconcilable_appointments` é `security_invoker` e só o `service_role` a lê: nada a fazer.
- Funções `security definer` executáveis por `authenticated` que tocam conversa ou tabela do §4:
  `fn_conversation_assign`, `fn_meet_action` e `fn_reply_action` (já no desenho); `fn_mesclar_contatos` (exige
  `manager`+, que vê tudo: nada a fazer); e **`fn_google_resolve`, que o desenho não cita**: exige `agent`+, MFA e que
  quem chama seja o dono do compromisso, mas não confere a conversa. Depois da T4b, o dono de um compromisso cuja
  conversa ele deixou de ver ainda resolve o conflito do Google nele. **Decidido pelo dono em 2026-12-05 ([#67](https://github.com/itConesul/CRMPI/issues/67#issuecomment-7441709078)): entra na T4**, conferindo a conversa; sem conversa, como hoje (Q-2).
- #103: os assinantes saíram no #219; não há emissor nem assinante no repositório. Nada foi medido no Realtime.

## 2. Função
```
fn_can_view_conversation(p_org uuid, p_assigned_to_user_id uuid, p_department_id uuid) returns boolean
  -- sql, stable, security definer; revoke de public e anon; grant a authenticated e service_role
```
Ordem das decisões, igual à de `lib/visibilidade/regra.ts`:
1. platform admin → vê; sem papel → não; `manager`/`admin` → vê.
2. `viewer` → com o interruptor ligado, só sem setor ou dos seus; desligado, vê.
3. dono → vê.
4. interruptor ligado e conversa de setor alheio → não.
5. `visibility_mode`, como hoje.

O interruptor é lido **dentro** da função (só o booleano `true` liga): um único ponto liga e desliga tudo.
A assinatura antiga é removida ao fim do apêndice, depois de os cinco dependentes migrarem. As três `plpgsql` são
recriadas na mesma migration (o `drop function` não as acusa, F5).

## 3. Conversas, mensagens e atribuição
- SQL de `../67-expediente-e-setor/02-design.md` §4.3, com a função nova: `conversations_agent_insert/update`,
  `messages_insert/update/delete` e o trigger `fn_guard_department_change`. `conversations_agent_delete` não volta.
- `conversation_assignment_events`: `insert` passa a exigir a conversa visível.
- `fn_conversation_assign`: quando há `auth.uid()`, confere a visibilidade antes de escrever; conversa invisível
  responde como inexistente (devolve zero linhas). `service_role` não muda.

### 3.1 Regra B no banco (RF-12) — acréscimo de 2026-12-05, **aprovado**
Faltou na spec original: a #67 deixou a trava no banco para a T4b decidir. Um gatilho cobre `fn_conversation_assign` (que
mantém o `auth.uid()` de quem chama), o `insert` e o `update` diretos. `service_role` não tem `auth.uid()` e passa: roteamento
e MCP seguem conferindo no código. Liberar (destino nulo) não é passar a ninguém e continua permitido.

```sql
create or replace function public.fn_guard_assignee_department() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or new.assigned_to_user_id is null or new.department_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.assigned_to_user_id is not distinct from old.assigned_to_user_id then return new; end if;
  if public.fn_is_platform_admin() or public.fn_role_at_least(new.organization_id, 'manager') then return new; end if;
  if not coalesce((select o.settings #> '{department_isolation,enabled}' = 'true'::jsonb
                     from public.organizations o where o.id = new.organization_id), false) then return new; end if;
  -- destino manager ou admin já enxerga tudo
  if coalesce(public.fn_member_role_in_org(new.assigned_to_user_id, new.organization_id), 'none') in ('manager','admin')
     then return new; end if;
  if exists (select 1 from public.department_members m where m.organization_id = new.organization_id
               and m.department_id = new.department_id and m.user_id = new.assigned_to_user_id) then return new; end if;
  raise exception 'assignee_outside_department' using errcode = '42501';
end $$;
revoke all on function public.fn_guard_assignee_department() from public, anon, authenticated;
drop trigger if exists conversations_guard_assignee_department on public.conversations;
create trigger conversations_guard_assignee_department
  before insert or update of assigned_to_user_id on public.conversations
  for each row execute function public.fn_guard_assignee_department();
```
Nenhuma tabela nem coluna nova. Com o interruptor desligado, nada muda.

## 4. Tabelas do F6
"Herda" = `exists` em `conversations` sob a RLS de quem consulta, somado à organização, para ler e escrever.

| Tabela | Hoje | T4b |
|---|---|---|
| `ai_reply_drafts` | função antiga | função nova |
| `agent_cases` | só organização | herda |
| `agent_case_events` | só organização | herda pelo caso |
| `contact_field_proposals`, `followup_enrollments`, `calendar_appointments`, `lead_checkpoints`, `ai_agent_runs` | só organização (escrita com papel em parte delas) | herda. Linha sem conversa: compromisso e follow-up criados à mão, como hoje; checkpoint, execução de agente e proposta, `manager`+ (Q-2) |
| `agent_inbox_items` | só organização | com conversa, herda; kind de conversa sem ela, `manager`+; aviso da organização, como hoje; `appointment_*` segue `calendar_appointments` (T3.3b, Q-1 e Q-2) |
| `crm_lead_activities` | regra de lead | lead **e**, quando conversacional, conversa; sem origem, `manager`+. `followup_scheduled` separa pelo `source_id` (T3.3, RF-10) |
| `demandas` | só organização | vê quem enxerga **todas** as conversas ligadas; sem conversa, como hoje (Q-3) |
| `demanda_conversas` | só organização; só o servidor lê | revogar `authenticated` |
| `ai_chunks` | só organização | trecho de origem "conversas", só `manager`+; os demais como hoje (Q-4) |
| `crm_lead_reactivations` | só organização | regra de lead (Q-5) |
| `lead_notes`, `lead_state` | só organização | vê quem enxerga **algum** lead do contato; contato sem lead, como hoje (Q-6) |
| `job_queue` | leitura por organização; uma rota lê `status` com sessão | revogar `authenticated`; antes, `agenda/agendamentos/[id]` passa a ler com client admin e `organization_id` (Q-7) |

As linhas da tabela valem **também com o interruptor desligado**, pelo `visibility_mode` de hoje (Q-1): é mudança de
comportamento no dia da atualização e vai para o changelog.

`before_send_traces` fica fora (a T3.2 não achou texto de conversa). Nenhuma coluna nova.

### Desvios na implementação (PR 2)
- `crm_lead_activities`: a regra de conversa vale só na **leitura**. A transferência grava a atividade pela sessão depois
  de transferir, quando quem transferiu pode já não ver a conversa; exigir na inserção perderia o registro.
- Duas funções `security definer` que o §4 não cita: `fn_demanda_visivel` (a ponte `demanda_conversas` deixa de ser
  legível pela sessão) e `fn_pode_ver_lead_do_contato` (para "não há lead" não se confundir com "não vejo o lead").
  **Aprovados pelo dono em 2026-12-05 ([#67](https://github.com/itConesul/CRMPI/issues/67#issuecomment-7444907572)), assim como a regra só na leitura.**

- **Revisão dos desvios (2026-12-05, aprovada pelo dono, [#67](https://github.com/itConesul/CRMPI/issues/67#issuecomment-7445575033)), depois dos testes vizinhos:** `demanda_conversas` **não** é revogada; segue a
  conversa (`fn_atrito_metrics` a lê com a sessão: a premissa "só o servidor lê" estava errada, o que altera a Q-7 só
  nesse ponto). `agent_inbox_items`, `crm_lead_activities` e `lead_checkpoints` **não** restringem a inserção. Fica em
  aberto: pela API ainda se insere nessas três uma linha que aponte para conversa invisível, como antes desta tarefa.
  A retomada passa a gravar a conversa no checkpoint.

- **Ajustes depois do e2e (2026-12-05, [#67](https://github.com/itConesul/CRMPI/issues/67#issuecomment-7446228982); decididos sob autorização geral do dono, a confirmar na revisão):**
  o checkpoint da devolução volta a ser gravado **sem** conversa (substitui a frase acima sobre a retomada) e a memória
  anterior é lida no servidor; função `fn_agenda_ocupacao` para o cálculo de horários livres contar os compromissos que
  quem marca não vê, devolvendo só início, fim e situação.

## 5. Rotas com client admin
`ai/inbox` (GET), `ai/inbox/[id]`, `ai/inbox/resolve-all` e `demandas/[id]` aplicam `lib/visibilidade` na consulta, antes
de ler ou escrever. `resolve-all` passa a resolver só o que quem chama enxerga. Cada uma sai da lista `pessoa` da
varredura, e o teto vai a zero.

Em `ai/inbox` (GET) o filtro vale para a lista **e** para o `open_count`, dentro da consulta: o `limit` corta depois do filtro (CA-7).

### Rotas e fila (PR 3)
As quatro rotas **não** repetem a regra em `lib/visibilidade`, como o texto acima previa: leem com a sessão, e a RLS é a
única fonte. As escritas provam pela sessão que a linha é visível e só então usam o client admin. `job_queue` perde todo
acesso de `anon` e `authenticated` (Q-7). Teto `pessoa` da varredura em 0.

### Desempenho (RNF-2), medido em 2026-12-05
Postgres 15 descartável sob Docker no WSL, máquina de desenvolvimento: **os tempos absolutos não valem para produção**;
vale a comparação. Contagem como `agent` em 5 mil conversas: sem a função 0,7 ms; função antiga (2 argumentos) 6,0 s;
`0253` 8,7 s; `0257` (papel e configurações uma vez por linha) 3,6 s. Com 100 mil conversas e a `0253`, listar as 50
primeiras levou 176 s.

**Limite que continua:** a função roda por linha e o grosso é `fn_user_role_in_org` (cerca de 0,5 ms por chamada aqui),
custo anterior a esta tarefa. **Antes de ligar o isolamento numa instalação grande, medir lá.** Reescrever a policy para
avaliar o papel uma vez por consulta é trabalho próprio.

## 6. Alternativas recusadas
| Alternativa | Por que não |
|---|---|
| Interruptor em cada policy | muitos pontos para esquecer; recusado no F6 |
| Manter a assinatura antiga ao lado da nova | um chamador esquecido ignoraria o setor em silêncio |
| Gravar `department_id` em cada tabela | a visibilidade tem de acompanhar a transferência (F6-2) |
| Uma migration única para tudo | revisão e reversão impraticáveis |

## 7. Living System Checklist
| Pergunta | Resposta |
|---|---|
| Entrada e saída | `PATCH /settings/department-isolation` → função → policies e as quatro rotas |
| Log | `department_isolation.changed`; a recusa de rota segue o audit existente |
| Tela | inbox, Central e ficha do contato passam a mostrar menos; nenhuma tela nova |
| Porta | nenhuma nova |
| Anti-morte | invariante de catálogo contra a assinatura antiga; varredura com teto `pessoa` zero; paridade SQL × TypeScript |
| Laço de retorno | se esconder demais, o `admin` desliga o interruptor (não desfaz a herança da conversa, Q-1) ou ajusta os setores da pessoa |
| Mapa vivo | `expediente-e-setor.architecture.json`: função → tabelas e rotas |

## 8. Riscos
| Risco | Resposta |
|---|---|
| Mudança de visão no dia da atualização, com o interruptor desligado | aceita pelo dono (Q-1); fragmento `exige_acao` não é preciso, declara-se em `capacidade_nova` |
| Função por linha lenta | `explain (analyze, buffers)` com ~100 mil conversas; se preciso, `exists` inline |
| `update.sh` recria a função antiga a cada reaplicação | o `drop` vem no fim; teste de update duas vezes, com dados |
| Realtime não avisa quem perdeu o acesso | provado na T8; a lista já refaz a busca ao voltar o foco |
| `UPDATE` direto que deixa a linha invisível ao autor falha | teste por fluxo: assumir, soltar, transferir, encerrar |
| União do nono dígito anula `conversation_id` em `calendar_appointments` e `lead_checkpoints` | a linha passa a seguir a regra de "sem conversa" (Q-2: o compromisso fica como hoje, o checkpoint vai a `manager`+); tratar em issue própria |
| #103 ainda aberta | conferir antes da implementação se o #219 a resolveu |
