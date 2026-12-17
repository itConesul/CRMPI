# 02 — Design

**Verificado em:** `6c585ff` · **Comando:** `git rev-parse --short HEAD`
Lido no código e no `baseline.sql`; **nada foi executado**.

## 1. O que existe hoje

| Peça | Onde | Observação |
|---|---|---|
| Critério da **Fila** | `app/api/v1/conversations/counts/route.ts`, `comandosDaFila(automaticoDaOrg)`, `InboxLayout.tsx` (`tabToFilter`) | `comando_da_conversa in comandosDaFila(...)`. **Depende do fato da organização** `automaticoDaOrg` (há agente automático no ar?). O badge e a aba dividem o mesmo predicado, vigiado por `tests/unit/badge-espelha-a-aba.test.ts` |
| Critério de **Em atendimento** | mesmos arquivos | `comando_da_conversa = 'humano'` **e** `status` fora de `CONVERSATION_TERMINAL_STATUSES` (`closed`, `archived`) |
| Quem manda | `fn_comando_da_conversa` (`supabase/baseline.sql`, ~17143), espelho em `lib/inbox/comando-da-conversa.ts` | Conversa com dono é `humano` **mesmo finalizada**; por isso `exclude_finished` |
| **Sessão de atendimento** | tabela `demandas` (`aberta_em`, `fechada_em`, `desfecho`, `dono_user_id`), ligada por `demanda_conversas`; em `conversations`: `service_revision`, `service_started_at`, `service_closed_at`, `current_demanda_id` | **Já existe.** `fn_service_inbound` abre uma demanda nova quando o cliente escreve numa conversa finalizada ou arquivada, com `aberta_em = m.sent_at` da mensagem recebida |
| Resposta humana | `messages.direction = 'outbound'` e `messages.sent_by_user_id is not null` | Mesmo critério de `fn_attendant_metrics` (`avg_first_response_seconds`) |
| `demanda_id` na mensagem | `messages.demanda_id` | `fn_service_inbound` o grava **só na mensagem recebida**. Nada no `baseline.sql` o grava na de saída (**NÃO VERIFICADO** em runtime; ver §2, TME) |
| Presença | `attendant_availability` (`is_available`, `last_heartbeat_at`) | `cron/attendant-heartbeat` desliga `is_available` após `HEARTBEAT_TIMEOUT_MINUTES = 15` (`lib/routing/eligibility.ts`) |
| Fuso da organização | `organizations.timezone` (default `America/Sao_Paulo`) | |
| Agregação já existente | `fn_attendant_metrics` (`SECURITY INVOKER`, `supabase/baseline.sql` ~5789), `GET /api/v1/metrics/attendants` | Mede **por conversa** (vida inteira), não por sessão. Não serve para o TME desta spec |
| RLS de leitura | `conversations_select` → `fn_can_view_conversation(org, assignee, ...)`; `demandas` e `demanda_conversas` têm policy **restritiva** `conversa_visivel_*` que herda a visibilidade da conversa | Uma função `SECURITY INVOKER` herda o alcance de graça |
| Realtime | publicação `supabase_realtime` inclui `messages`, `conversations`, `crm_leads`, … (`baseline.sql` ~5013) | **`attendant_availability` e `demandas` não estão nela** |
| Hook de Realtime da lista | `hooks/inbox/useConversationsRealtime.ts`, `hooks/realtime/useRealtimeChannel.ts`, `useRefetchDeSeguranca.ts`, `lib/realtime/agrupar-recargas.ts` | Padrão do projeto: assinar, agrupar recargas, refetch de segurança |
| Porta | `lib/navigation/catalogo.ts` (grupo `analise`; `/app/metrics` = "Desempenho") | Gate: `tests/unit/navegacao-completude.test.ts` |
| Papéis | `requireRole("manager", ...)` (`lib/auth/require-role`) | |

**NÃO VERIFICADO:**
- se `fn_can_view_conversation` aplica o isolamento por **departamento** e por **unidade** ao gerente quando ligados (a spec #263 diz que sim; CA-10 é quem prova);
- se existe índice que sirva a `conversations (organization_id, status, status_changed_at)` e a `messages` por conversa e `sent_at` (**medir com `EXPLAIN` em volume antes de propor qualquer índice**);
- de onde sai a lista de membros com papel `agent`+ e seus nomes (a tabela de papéis; a rota `app/api/v1/attendants/availability/route.ts` existe e é o primeiro lugar a olhar, **sem eu ter lido o que ela devolve**; a conferir na T1).

## 2. Decisões

### Sem tabela de sessão
A #72 reservou `attendance_sessions` para o caso de o TME por reabertura não ser derivável. **É derivável**:
`demandas` já é a sessão (uma por abertura, uma nova a cada retorno do cliente) e `demanda_conversas` a liga à
conversa. Nenhuma tabela, coluna ou trigger novos.

### TME
Para cada demanda `d` aberta hoje, com conversa `c` (via `demanda_conversas`):

`TME(d) = min(m.sent_at) − d.aberta_em`, onde `m` são as mensagens de **saída com pessoa** (`sent_by_user_id is not null`)
em `c` com `m.sent_at ≥ d.aberta_em` **e** `m.sent_at <` a abertura da sessão seguinte da mesma conversa (se
houver).

O limite superior é obrigatório: a resposta humana não carrega `demanda_id` (§1), então sem ele a resposta
dada à sessão de amanhã contaria como a primeira resposta da sessão de hoje que ficou sem resposta.
A pessoa do operador é `sent_by_user_id` **dessa primeira mensagem**.

O número da tela é a média de `TME(d)` das sessões com resposta. Mensagem do robô (`sent_by_user_id is null`) não
é resposta humana.

| Alternativa | Por que não |
|---|---|
| Reusar `avg_first_response_seconds` de `fn_attendant_metrics` | Mede a vida inteira da conversa: cliente que volta no dia seguinte entra na conta da primeira sessão |
| Gravar `demanda_id` nas mensagens de saída (trigger ou escrita no envio) | Mexe no caminho de envio e em dado existente; é schema/comportamento fora desta spec |
| Tabela `attendance_sessions` | Recusada na #72 enquanto der para derivar; dá |

### A função
`public.fn_painel_supervisao(p_org uuid, p_fila_inclui_automatico boolean) returns jsonb`
(`language sql stable`, `security invoker`, `set search_path = public`). O nome segue o par de
`fn_attendant_metrics`; a numeração da migration é a **próxima livre à época** (hoje a última é a `0269`).

- **`p_fila_inclui_automatico`** é o `automaticoDaOrg` da regra da Fila, **resolvido pela rota** com a mesma
  função que a rota de contadores usa (`orgTemAutomatico`) e passado como parâmetro. A função não reimplementa
  a regra: reimplementar criaria o terceiro lugar onde "o que é a Fila" mora.
- **"Hoje"** é `date_trunc('day', now() at time zone o.timezone)` com `o.timezone` lido da própria organização,
  dentro da função. A rota **não** decide o fuso.
- **Escopo:** `p_org` filtra a organização explicitamente (doutrina); o **alcance** vem da RLS, porque é
  `SECURITY INVOKER`. A rota chama com o client do usuário (cookie), **nunca** o admin client.
- **Retorno** (`jsonb`):
  ```
  { "na_fila": int, "em_atendimento": int, "finalizados_hoje": int,
    "tme_medio_segundos": number|null, "sessoes_com_resposta": int,
    "operadores": [ { "user_id", "online": bool, "chats_abertos": int,
                     "tme_medio_segundos": number|null, "sessoes_com_resposta": int } ] }
  ```
- **Hardening (CLAUDE.md, migrations §9):** termina com `revoke execute ... from public, anon;` e
  `grant execute ... to authenticated, service_role;` (as **duas** origens). Vigiado por
  `tests/invariants/hardening-definer-varredura.test.ts` (que varre `security definer`; esta é `invoker`, então
  o CA-09 prova a negação à chave anônima diretamente).
- **Baseline:** apêndice idempotente (`create or replace function`) **acima do bloco de varredura anon**,
  rotulado `-- ---- painel de supervisão (migration NNNN) ----`; linha no `MANIFEST.md`; `lib/database.types.ts`
  só com o trecho da função (não regenerar o arquivo inteiro).
- **Quem já instalou:** `update.sh` reaplica o baseline; `create or replace function` não depende de dado.
  Voltar a imagem (`agent.sh`) deixa a função no banco sem uso: inofensivo.

### Operadores na tabela
Todas as pessoas com papel `agent`+ **dentro do alcance de quem vê**, inclusive as sem nenhuma conversa
(para o gerente ver quem está online e livre).
**O alcance da LISTA é o da RLS de `user_organizations`, não o das unidades — e isso é intencional.** O gerente
restrito a uma unidade vê o nome de todas as pessoas `agent`+ da organização (a RLS de `user_organizations` já lhe
dá isso hoje), mas os números de conversa de cada pessoa passam pela RLS de `conversations` e respeitam a unidade
dele. O CA-10 prova o recorte dos contadores; a lista de nomes não é recortada por desenho. `online` = `attendant_availability.is_available`.
**Dependência honesta:** sem o heartbeat (#310) um atendente com o sistema aberto cai para Offline em 15 min; a
tabela mostraria "Offline" para quem está trabalhando. A tela mostra o horário da última atividade
(`last_heartbeat_at`) ao lado, e a spec fica `bloqueada` para o **CA-08 em E2E** até o #310 entrar na `develop`.

### Atualização ao vivo
Sem mudar a publicação (schema):
- **Conversas:** a tela assina `conversations` pelo `useRealtimeChannel`, agrupa recargas (`agruparRecargas`) e
  refaz **uma** leitura da rota. Já está na publicação.
- **Presença e TME:** `attendant_availability` e `demandas` não estão na publicação, então vão por refetch a
  cada **30 s** (`useRefetchDeSeguranca` ou `refetchInterval`). É o limite de CA-11.
- **NÃO VERIFICADO:** se `useRefetchDeSeguranca` já pausa em aba oculta. A T2 mede e, se não pausar, usa `refetchIntervalInBackground: false` do TanStack Query.

| Alternativa | Por que não |
|---|---|
| Pôr `attendant_availability` na publicação | Muda o schema; ganho de presença em tempo real que 30 s já serve |
| Polling de tudo, sem Realtime | Contradiz a decisão da #72 e atrasa "finalizar" |
| Várias contagens PostgREST como a rota de contadores, TME em TypeScript | Sem função no banco (opção B da Q-7): funciona para os contadores, mas o TME exige juntar demandas e mensagens e paginar linhas até o servidor; é mais lento e é lógica de negócio fora do banco |

### Contrato da API
`GET /api/v1/supervision` (`manager`+): resposta pelo `ok()`; erros pelo `fail()`. Sem query além de
`X-Request-Id`. Org da organização ativa. Sem auditoria (leitura). `403` para papel menor; `404`/`500`
com o mesmo formato de erro das demais rotas.

**Como a T1 implementou** (`app/api/v1/supervision/route.ts`):
- `p_fila_inclui_automatico = comandosDaFila(automaticoDaOrg).includes("automatico")`. O parâmetro é o
  **inverso** do fato: organização **sem** automático no ar => a Fila inclui o comando automático. Passar
  `automaticoDaOrg` direto trocaria os dois casos (sabotagem provada no `route.test.ts`).
- Cada operador ganha, na rota, `name` (só `full_name`, por `nomesDosAtendentes`; `null` sem service role) e
  `last_heartbeat_at` (de `attendant_availability`, pelo client do usuário). É o horário que a §Operadores
  pede ao lado do Online/Offline; a função não muda. Falha nessa leitura deixa o campo `null` e não derruba
  o painel.
- `statement_timeout` (SQLSTATE `57014`) => `422 painel_acima_do_limite`, sem número nenhum (risco 4 do
  `05-revisao.md`). Qualquer outro erro do banco => `500 internal_error`.
  **A T1 entrou com `503`; a T2 trocou para `422`.** O `503` é repetido sozinho pelo `apiClient`
  (3 tentativas) e pelo `retry` padrão do TanStack (mais 2): até 9 leituras de ~8 s por carga para dar o
  mesmo erro. Acima do limite é recusa que se repete, não indisponibilidade passageira.

**Como a T2 implementou** (`app/app/supervisao/`, `hooks/supervisao/usePainelDeSupervisao.ts`):
- Refetch de 30 s pelo `refetchInterval` do TanStack com `refetchIntervalInBackground: false`. **Medido na
  leitura do código:** `useRefetchDeSeguranca` não pausa em aba oculta (é um `setInterval` sem guarda de
  visibilidade), então não serve aqui.
- Realtime de `conversations` agrupado por `agruparRecargas` (2 s), e a recarga usa
  `cancelRefetch: false`: com a leitura perto de 8 s, cancelar a que está em voo a cada mudança faria o
  painel nunca terminar numa organização movimentada. **Uma leitura em voo por vez** (risco 4).
- `retry: false` na consulta: nenhum erro desta rota melhora sendo repetido no mesmo segundo.
- **Porta:** `catalogo.ts`, grupo `analise`, `minRole: "manager"`, **fora do sidebar** — está no hub
  `/app/analise` e no ⌘K. O sidebar já estourou a dobra de 900 px uma vez (`navegacao-registry.test.ts`);
  subir a tela para ele é decisão de produto, a medir na dobra antes.
- **TME na tela é o tempo corrido**, o único que `fn_painel_supervisao` devolve. O TME no expediente
  (emenda DT-03 de 2026-12-16, CA-16) muda o corpo da função e por isso pede aprovação de schema na #72;
  não entrou nesta tarefa.

### Tela
`app/app/supervisao/page.tsx`: quatro cartões (cada um é link, RF-07) e a tabela. Textos em português pelo
dicionário existente. Estados: carregando, vazio explicado (RNF-04), erro com "tentar de novo". Em 390 px a
tabela vira lista de cartões.

## 3. Dados
**Uma função nova em `public`. Nenhuma tabela, coluna, índice, constraint ou mudança de RLS ou de publicação.**
Se a medição de `EXPLAIN` pedir índice, ele **não** entra por esta spec: vira adendo e nova aprovação (RNF-01).

## 4. Rastreabilidade
| Requisito | Onde |
|---|---|
| RF-01, RF-10 | §2 Tela; `catalogo.ts` |
| RF-02, RF-03 | §2 A função; §1 (critérios) |
| RF-04 | §2 A função ("hoje") |
| RF-05, RF-06 | §2 TME; §2 Operadores |
| RF-07 | §2 Tela |
| RF-08 | §2 Atualização ao vivo |
| RF-09 | §1 (RLS), §2 A função |
| RNF-01 a RNF-04 | §2, §3 |

## 5. Living System Checklist
- **Entrada e saída:** entra pelos números que o resto do sistema já produz (conversas, demandas, mensagens,
  presença); sai na tela do gerente e nos links para a caixa de entrada.
- **Log:** leitura, sem auditoria. Os fatos que ela lê já são auditados na origem (finalizar, assumir, transferir).
- **Tela:** `/app/supervisao`.
- **Porta na navegação:** item novo em `lib/navigation/catalogo.ts` (grupo `analise`), com descrição.
- **Anti-morte:** a tela existe para o gerente ver conversa parada; cada contador leva à aba onde ele age
  (RF-07). A fila que cresce sem ninguém online fica visível na própria tabela (todos Offline).
- **Laço de retorno:** o gerente vê a espera subir, abre a Fila, atribui ou transfere; o TME do dia seguinte
  mostra se funcionou. O painel não age sozinho.
- **Mapa vivo:** peça nova com ≥ 2 arestas (lê `conversations`, `demandas`, `messages`, `attendant_availability`);
  entra em `docs/architecture/` na T3 (**a conferir qual arquivo**; não verificado aqui).
