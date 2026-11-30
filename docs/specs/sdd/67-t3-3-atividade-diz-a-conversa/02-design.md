# 02 — Design

**Verificado em:** `a28f695` (develop, 2026-11-30) · **Comando:** `git rev-parse --short HEAD`

## 1. O que existe hoje (verificado)

| Peça | Onde | Observação |
|---|---|---|
| A tabela | `supabase/baseline.sql:1405-1418` | `id, organization_id, lead_id (not null), contact_id, source_module, source_id, type, payload, metadata, performed_at, created_at, performed_by_user_id`. Mais, por apêndice (migration 0071): `actor_kind`, `actor_agent_id`, `reason`, `evidence`. **Nenhuma coluna de conversa** |
| Policy de leitura | `supabase/baseline.sql:6366` (`crm_lead_activities_select`) | Olha só o **lead** (`fn_can_view_lead`). A T3.3 **não a muda** |
| Trigger de organização | `supabase/baseline.sql:830-845` (`fn_validate_activity_lead_org`), `:3058` (`BEFORE INSERT`) | Confere que o **lead** é da mesma organização (`lead_not_found` 23503, `lead_org_mismatch` 23514). **Não** olha conversa |
| FK de outras tabelas para conversa | `supabase/baseline.sql:3111, 3291, 5246, 7343, 7649, 7679, 10345, 11490, 15212, 19023, 21664` | **Todas simples**: `references conversations(id)`. Nenhuma composta com `organization_id`. `conversations` só tem `pkey` e `conversations_unique_per_contact_session` (`:2168-2181`): **não** tem `unique (id, organization_id)` |
| Realtime | `supabase/baseline.sql:5014` | `crm_lead_activities` está na publicação. Coluna nova **não** muda quem recebe, mas entra no payload do evento |
| Funil de montagem da linha | `lib/leads/activity-emitter.ts:82-109` (`buildLeadActivityRow`) | **Uma** função monta a linha para `emitLeadActivity` (client Supabase) e para `emitAgentActivityForContact` (`lib/leads/agent-activity.ts:37`, `pg.Pool`). É o lugar onde a coluna passa a ser gravada |
| Escritores que **não** passam pelo funil | `lib/ai/handoff/orchestrator.ts:199` (insert direto, client admin), `lib/leads/stage-operations.ts:547` (`stage_changed`, **não conversacional**) | O primeiro precisa gravar a conversa **por conta própria** |
| Escritores em SQL | `supabase/baseline.sql:17794, 18826, 19149, 19617, 20907, 21329` | Tipos `contacts_merged`, `demand_closed` e os da agenda (`appointment_*`). **Nenhum** dos sete tipos conversacionais: não são alcançados |
| Vocabulário | `lib/leads/activity-vocabulary.ts` (`ActivityType`; rótulos exaustivos) | Os sete tipos existem aqui. **Sem `CHECK` no banco, de propósito** (cabeçalho do arquivo e `CLAUDE.md`) |
| Ordem do `update.sh` | `setup-kit/update.sh:140-175` (baseline) antes de `:265` (`up -d`) | O schema é aplicado **antes** de a imagem nova subir. O baseline roda **sem** `ON_ERROR_STOP` |
| Número de migration | `supabase/migrations/` até `0244`: o PR **#156** foi mergeado em 2026-11-30 e anexou o seu apêndice ao fim do `baseline.sql` (a partir da linha 23998) | A desta tarefa é a **`0245`**, a menos que outra entre antes: **conferir `ls supabase/migrations` no dia do PR**. O apêndice vai **depois** do que estiver no fim do baseline. As linhas do `baseline.sql` citadas acima (todas antes da 23998) **foram reconferidas contra a `develop` de 2026-11-30**: só houve acréscimo no fim |

**Onde a conversa está hoje, por tipo** (lido nos emissores): ver a tabela de `01-requisitos.md`. O `ai_turn` é o caso difícil:
`inbound-turn.ts:3722` grava `sourceId: liveJob().id` (o id do **job**, em `job_queue`) e o `payload` carrega só
`added_commitments`, `added_objections` e `next_action_changed`. A conversa chega ao backfill **só** por
`job_queue.payload->>'conversation_id'`, e o job pode ter sido expurgado pela retenção.

**`input.conversationId` está no escopo do emissor do `ai_turn`:** é usado no mesmo corpo de função
(`inbound-turn.ts:3432, 3650, 3688`, dentro de `executarTurnoDoAgente`, que começa em `:1506`). Então, **para linhas
novas**, o `ai_turn` **consegue** gravar a conversa: a perda de origem é um problema do **histórico**, não do emissor.

Para reproduzir (rode, não confie neste texto):
```bash
grep -n "create table if not exists \"public\".\"crm_lead_activities\"" -i supabase/baseline.sql              # a tabela, sem conversa
git grep -nE "emitLeadActivity\(|emitAgentActivityForContact\(" -- app lib workers ':!*.test.*'               # emissores do funil
git grep -nE "from\(\"crm_lead_activities\"\)\.insert|insert into crm_lead_activities" -- app lib workers ':!*.test.*'   # os que NÃO passam pelo funil
grep -nE "insert into public.crm_lead_activities" -i supabase/baseline.sql                                    # escritores em SQL (6)
grep -nE "references (public\.)?conversations\(id\)" supabase/baseline.sql                                    # FKs simples
ls supabase/migrations | tail -3; gh pr list --state open --json number,files --jq '.[]|select(.files[].path|test("migrations"))|.number'
```

**NÃO VERIFICADO:**
- **A proporção de atividades conversacionais sem origem** numa instalação real (T3.2 (iv)). A consulta existe em
  `04-tarefas.md` da #67 e executa; o ambiente de desenvolvimento não tem dado de produção. **Esta spec não promete um
  número.**
- Que o `payload` dos tipos **fora** dos sete (`send_vetoed`, `promise_unowned`, `next_action_*`, `note`) **não** carrega
  conteúdo de conversa. Medir na **T0** (só leitura) antes de congelar a lista (**Q-3**).
- O custo do `UPDATE` do backfill e da criação do índice em volume real. O número de linhas dos sete tipos numa instalação
  grande **não foi medido**.
- **Quais dos cinco emissores chamam** `registraFalhaDeAtividade` (`lib/leads/activity-write-failure.ts`) quando o insert
  falha. O helper existe e grava `crm.activity_write_failed` em `event_log` (lido); a busca mostra que quem o usa são rotas de
  lead, agenda e follow-up, **não** os emissores de conversa. Relevante para R-2.
- Que a cascata de anonimização LGPD (`fn_lgpd_cascade_redact_contact`) não precise saber da coluna nova: `conversation_id` é
  um uuid sem dado pessoal, e a função atualiza `payload`/`metadata`/`reason`, não esta coluna. **Lido, não executado.**

## 2. Decisão de design

**A atividade guarda um ponteiro para a conversa; a regra de quem vê é da T4b.** É o `conversation_id` (e não o
`department_id`), para a visibilidade **acompanhar a transferência** (decisão F6-2): se a conversa muda de setor, a
atividade vai junto, sem reescrever linha.

### 2.1 A coluna
```sql
alter table public.crm_lead_activities
  add column if not exists conversation_id uuid
  references public.conversations(id) on delete set null;

create index if not exists idx_lead_activities_conversation
  on public.crm_lead_activities (conversation_id) where conversation_id is not null;
```
- **FK simples, não composta (Q-1).** A composta exigiria `unique (id, organization_id)` em `conversations`, uma tabela
  grande e quente, só para amarrar a coluna. Há **onze** FKs simples para ela no baseline (precedente). A garantia de mesma
  organização vem do **trigger** (§2.3), que é o que `fn_validate_activity_lead_org` já faz para o lead.
- **`on delete set null` (Q-2).** Diferente de `conversations.department_id` (cujo `null` significa "visível a todos", e por
  isso a T4a usou `no action`), aqui o `null` é o **lado seguro**: a regra do dono dá a atividade conversacional sem origem
  **só a `manager`+**. Apagar a conversa (a API nunca apaga depois da #99; só `service_role`) **não** perde a história do lead
  (anti-pattern nº 7, cascata fantasma) e **não** abre a atividade a quem não via.
- **Índice parcial** `where conversation_id is not null`: só as linhas conversacionais o pagam, e é o que a policy `exists` da
  T4b vai usar. **`create index` comum, não `concurrently`:** o runner envolve a migration em transação. O custo em volume
  **não foi medido** (NÃO VERIFICADO).
- **Sem `NOT NULL` e sem `CHECK`** (RF-6): coluna de vocabulário aberto; um clone com atividade legada quebraria o
  `update.sh`.

### 2.2 O vocabulário conversacional, uma vez só
`lib/leads/activity-vocabulary.ts` ganha:
```ts
export const ATIVIDADES_DE_CONVERSA = [
  "ai_turn", "handoff_triggered", "handoff_resolved",
  "conversation_claimed", "conversation_transferred", "conversation_released", "conversation_ai_paused",
] as const satisfies readonly ActivityType[];
export type AtividadeDeConversa = (typeof ATIVIDADES_DE_CONVERSA)[number];
```
O tipo `EmitLeadActivityInput` vira uma **união discriminada**: `type: AtividadeDeConversa` **exige** `conversationId: string`;
os demais não o aceitam como obrigatório. **O compilador é o gate** (precedente: `ACTIVITY_LABELS` é `Record<ActivityType,
string>` exaustivo). O invariante de CA-7 confere que a lista do backfill (SQL) é a mesma.

**Em tempo de execução** (`buildLeadActivityRow`): tipo conversacional sem `conversationId` **grava a linha mesmo assim** (a
timeline é fire-and-forget e não pode derrubar a operação, `activity-emitter.ts:54`) e emite um **aviso estruturado**
`atividade_conversacional_sem_conversa` com `{ type, source_module }` (nunca o texto). É o laço de retorno: o defeito aparece no
log, não numa conversa de outro setor lida por quem não devia.

### 2.3 O trigger de organização (RF-8)
`fn_validate_activity_lead_org` ganha um ramo: se `new.conversation_id is not null`, a conversa tem de existir **e** ser da
`new.organization_id` (`conversation_org_mismatch`, errcode `23514`). O gatilho passa de `BEFORE INSERT` a
`BEFORE INSERT OR UPDATE OF conversation_id`, para o backfill e um `UPDATE` futuro também passarem por ele. `create or
replace function` e `create or replace trigger`: idempotentes.

**A função passa a ser `security definer` (review do #158, medido pelo revisor).** Hoje ela **não** é: roda com o papel de
quem insere, então a consulta nova a `conversations` passa pela RLS dessa pessoa (`conversations_select` →
`fn_can_view_conversation`). A transferência (`transfer/route.ts`) chama `fn_conversation_assign` e só **depois**
`registrarTrocaDeComando`, que grava a atividade com o client da **sessão**: um `agent` em `own` ou `own_and_unassigned` já
não vê a conversa nesse momento, o `select` do gatilho volta vazio e o insert é recusado com `conversation_org_mismatch`. A
falha só vira `logger.warn`, e se perde a linha e o motivo que a pessoa escreveu. O `release` em modo `own` deve cair no mesmo
caso (deduzido da regra, **não testado**). O revisor reproduziu com o `baseline.sql` da `develop` num
`pgvector/pgvector:pg15` descartável, como `authenticated` em `own_and_unassigned`: **sem** `conversation_id` o insert passa;
**com**, é recusado; com a função `security definer`, o mesmo insert passa.

Por isso o corpo da função fica `security definer`, mantém o `set search_path to 'public', 'pg_temp'` que já tem e qualifica
**todo** objeto (`public.conversations`, `public.crm_leads`). A migration termina com os dois `revoke` da doutrina:

```sql
revoke execute on function public.fn_validate_activity_lead_org() from public, anon, authenticated;
```

O baseline hoje concede a função a `anon`, `authenticated` e `service_role` (`baseline.sql:4617-4619`) e o Postgres a dá a
`PUBLIC` ao criá-la. O `revoke` **não foi testado** pelo revisor: a T1 o prova. O gatilho dispara sem que quem insere precise
de `EXECUTE` (o privilégio é conferido na criação do gatilho, não a cada disparo); **é isso que o CA-5 mede, com sessão real**,
e não se presume. Esta é a **única** mudança de grant da T3.3: a de RNF-1 passa a abrir essa exceção, e
`tests/invariants/hardening-definer-varredura.test.ts` — que varre toda `security definer` de `public` — passa a ser o que
vigia o `revoke`.

### 2.4 O backfill (RF-3, RF-4)
Três `UPDATE`s, **em ordem de confiança**, cada um com `where conversation_id is null and type = any(<os sete>)`, e cada um
resolvendo a conversa **só se ela existir e for da mesma organização**:

| # | Origem | Casa quando |
|---|---|---|
| 1 | `payload->>'conversation_id'` | é um uuid (regex) **e** existe `conversations(id)` na mesma `organization_id` |
| 2 | `source_id` | `source_module in ('human-handoff', 'escalacao.retomada', 'inbox.comando')` **e** existe `conversations(id)` na mesma organização |
| 3 | `job_queue` do `ai_turn` | `type = 'ai_turn'` **e** `job_queue.id = source_id` **e** `job_queue.payload->>'conversation_id'` é uuid de conversa da mesma organização |

- **A conversão para `uuid` fica dentro de `case when <regex> then ... end`**: o planejador pode avaliar o `cast` antes do
  filtro, e um valor que não é uuid derrubaria a migration inteira num clone com dado sujo.
- **Sem palpite.** Não se procura "a conversa do contato" nem "a mais recente": mais de uma conversa por contato é possível, e
  adivinhar mostraria a atividade à equipe errada. O que não casa fica **`null`**.
- **Sem ID fixo, sem tabela temporária, sem `BEGIN`/`COMMIT`** (doutrina de migrations; portável em `psql` puro).
- **Idempotente:** `where conversation_id is null`. Re-aplicar não toca linha preenchida.
- **Auto-curativa:** corrige o que o `update.sh` de um clone encontrar; nada depende de a coluna ter sido criada agora.

### 2.5 Os emissores (RF-2)
| Emissor | Muda |
|---|---|
| `human-handoff.ts:205` | passa `conversationId: ids.conversationId` |
| `retomada.ts:319` | passa `conversationId` (já está no escopo) |
| `atividade-de-comando.ts:134` | passa `conversationId: entrada.conversationId` (já é parâmetro) |
| `inbound-turn.ts:3722` (`ai_turn`) | passa `conversationId: input.conversationId` |
| `orchestrator.ts:199` | o `insert` direto ganha `conversation_id: input.conversationId`. **Não** é migrado para o funil nesta tarefa (mudaria o ator e o `metadata`); uma linha de diferença |

`AgentActivityInput` (`agent-activity.ts`) e `EmitLeadActivityInput` ganham o campo; `buildLeadActivityRow` o grava como
`conversation_id`, e o `insert ... values` de `agent-activity.ts:95` ganha a coluna. **`payload.conversation_id` e `source_id`
não mudam** (RNF-1): quem lê o payload continua funcionando. A coluna passa a ser a **fonte da verdade**; a duplicação do
payload é dívida declarada e não é paga aqui.

### 2.6 O apêndice do `baseline.sql` (RF-9)
Bloco rotulado `-- ---- crm_lead_activities.conversation_id (migration 0NNN) ----`, **no fim do arquivo, depois do que já
estiver lá** e **acima do bloco de varredura anon** (como manda a issue #67). Conteúdo: a coluna, o índice, a função e o
trigger de §2.3 e os três `UPDATE`s de §2.4. Tudo `if not exists` / `create or replace` / `where conversation_id is null`.
Validar num `pgvector/pgvector:pg15` descartável, **install** (`ON_ERROR_STOP=1`) e **update** (re-aplicar sem a flag).

### Alternativas recusadas
| Alternativa | Por que não |
|---|---|
| Gravar o **`department_id`** na atividade | Congela o setor no momento da emissão. A conversa muda de setor (transferência) e a atividade ficaria no setor antigo. É o que a decisão F6-2 já recusou |
| Derivar a conversa por `source_id` **sozinho** (opção (c) da pergunta 2) | `source_id` é `uuid` sem tabela declarada: para `ai_turn` é o job, e para os módulos de agenda e CRM é outra coisa. Só vale por módulo, como em §2.4 |
| Esconder **categorias de tipo** sem olhar a conversa (opção (b)) | Esconde atividade do próprio dono do atendimento. Recusada pelo dono |
| FK **composta** com `unique (id, organization_id)` em `conversations` | Índice único novo numa tabela quente só para uma garantia que o trigger já dá. Reavaliar se a T4b criar o índice por outro motivo |
| `CHECK (type not in (…) or conversation_id is not null)` | Quebra o `update.sh` do clone com atividade legada, e a coluna `type` é de vocabulário aberto (`CLAUDE.md`) |
| **Trigger no banco** que preenche a conversa sozinho | Trigger não conhece a conversa do `ai_turn` (o job é a única pista) e esconderia o esquecimento do emissor em vez de reprová-lo |
| Migrar o `orchestrator` para o funil já nesta tarefa | Muda ator e `metadata` da linha de handoff; escopo maior que "só grava" |
| Backfill pela "conversa mais recente do contato" | É palpite: mostraria a atividade à equipe errada. O que não tem origem fica `null` |

## 3. Contratos
Os **nomes são proposta**.

```ts
// lib/leads/activity-vocabulary.ts (a alterar)
export const ATIVIDADES_DE_CONVERSA: readonly [...]; export type AtividadeDeConversa;

// lib/leads/activity-emitter.ts (a alterar)
type EmitLeadActivityInput =
  | (Base & { type: AtividadeDeConversa; conversationId: string })       // obrigatório: não compila sem
  | (Base & { type: Exclude<ActivityType, AtividadeDeConversa>; conversationId?: never });
interface LeadActivityRow { /* … */ conversation_id: string | null }

// lib/leads/agent-activity.ts (a alterar): AgentActivityInput herda a mesma união; o insert grava a coluna
```
Migration (`supabase/migrations/<ts>_0NNN_atividade_diz_a_conversa.sql`) e o apêndice do `baseline.sql` (§2.6). Regenerar
`lib/database.types.ts`. Linha no `MANIFEST.md`.

## 4. Dados
- **Schema:** **uma coluna** nulável, **um índice** parcial, **uma função** substituída e **um trigger** redefinido em
  `crm_lead_activities`. **Nenhuma** tabela nova, policy ou constraint de dado. **Um** grant muda: o `revoke` de `fn_validate_activity_lead_org` (§2.3).
- **Quem já instalou:** o `update.sh` aplica o baseline **antes** de subir a imagem nova (`update.sh:149` e `:265`). Uma
  imagem **antiga** sobre o banco novo segue funcionando (coluna nulável, `agent.sh` reverte a imagem e nunca o banco).
- **Dados existentes:** o backfill é parte da migration e do apêndice; nenhuma constraint nova depende dele.

## 5. Rastreabilidade
| Requisito | Onde é atendido |
|---|---|
| RF-1 | §2.1 |
| RF-2 | §2.5 |
| RF-3, RF-4 | §2.4 |
| RF-5 | §2.4 (`type = any(<os sete>)`) |
| RF-6 | §2.2; §2.1 (sem `CHECK`) |
| RF-7 | §2.2 (união discriminada; aviso em `buildLeadActivityRow`) |
| RF-8 | §2.3 |
| RF-9 | §2.4 (idempotente) e §2.6 |
| RNF-1 | §2.5 (payload e `source_id` não mudam); §4 |
| RNF-2 | §2.4 (três instruções, nenhum laço) |

## 6. Living System Checklist
(`docs/doctrine/sistema-vivo.md`) — cada resposta nomeia o artefato concreto.
- **Entrada e saída:** entrada = os cinco emissores de §2.5, que passam a informar a conversa; saída = a coluna
  `crm_lead_activities.conversation_id`. **Consumidor real:** **nenhum em produção nesta tarefa**; o primeiro é a **policy da
  T4b** (e a composição da T3.5). Peça sem consumidor entre os dois PRs é o anti-pattern nº 3 do `CLAUDE.md`: o risco R-1 o
  declara, e a **T4b é a próxima da fila depois da T3**. A coluna já é lida por **CA-1/CA-7** (invariantes).
- **Emite atividade/log:** o aviso `atividade_conversacional_sem_conversa` (§2.2), com tipo e módulo, nunca texto. A atividade
  em si **já** aparece na linha do tempo.
- **Aparece na tela:** **não nesta tarefa**: a coluna não é exibida. O efeito aparece na T4b.
- **Porta na navegação (`lib/navigation/registry.ts`):** não se aplica (não cria tela).
- **Mecanismo anti-morte:** o **compilador** (união discriminada, §2.2) reprova emissor novo sem conversa, e o **invariante de
  paridade** (CA-7) reprova a lista do SQL divergindo da do TypeScript.
- **Laço de retorno (o que muda quando erra):** o erro é **`null`**, que a regra do dono dá só a `manager`+: a falha é
  **fechada** (uma atividade some para quem a via, nunca aparece para quem não devia). Fica visível no aviso estruturado e na
  contagem de linhas conversacionais com `conversation_id is null`, que a T3.2 (iv) mede.
- **Mapa vivo (`docs/architecture/`):** a aresta "atividade → conversa" liga `crm_lead_activities` a `conversations` e aos
  emissores, e o consumidor declarado é a policy da T4b (DoD 13); entra no PR de código.

## 7. Riscos
| # | Risco | Mitigação |
|---|---|---|
| R-1 | Coluna sem consumidor até a T4b | A T4b é a próxima da fila; os invariantes de CA-1 e CA-7 já a leem |
| R-2 | Imagem nova sobre um baseline que falhou parcialmente (o `update.sh` roda o baseline **sem** `ON_ERROR_STOP`): o `insert` com a coluna inexistente **falha**, e a timeline é fire-and-forget | O `update.sh` aplica o baseline antes de subir a imagem e avisa se falhar. O helper `registraFalhaDeAtividade` (alerta em `event_log`) **não é chamado** pelos emissores de conversa (§1, NÃO VERIFICADO): a T6 confere cada um e liga o helper onde faltar, para que a perda não seja silenciosa |
| R-3 | O backfill erra por dado sujo (`payload` sem uuid) | `case when <regex>` antes do `cast`, e teste com linha suja (CA-1) |
| R-4 | O `ai_turn` histórico fica quase todo `null` (job expurgado) | **É o desenho**: vira `manager`+. A proporção real **não foi medida**; se for alta, o dono decide se isso basta (a T3.2 (iv) existe para isso) |
| R-5 | O `UPDATE` e o índice travam a tabela em instalação grande | Só linhas dos sete tipos; **não medido em volume**. Se a medição mostrar custo, o backfill vira lote |
| R-6 | Conflito de número e de fim do `baseline.sql` com outra migration que entre antes (o #156, `0244`, já entrou) | Número = o próximo livre no PR (hoje a `0245`); apêndice **depois** do que estiver no fim; `git fetch` e merge da `develop` antes (higiene de branch) |
| R-7 | Tipo conversacional fora dos sete (`send_vetoed`…) | T0 mede; **Q-3** decide; a constante é uma só e ampliá-la é uma linha |
| R-8 | Com `security definer`, a consulta ao **lead** do gatilho também deixa de passar pela RLS de quem insere: um lead que a pessoa não vê, mas da mesma organização, antes dava `lead_not_found` e agora passa pela verificação | A policy de **insert** de `crm_lead_activities` segue valendo e é quem decide quem grava; o gatilho só confere organização. **Não medido**: a T1 inclui o caso "sessão que não vê o lead", para o efeito ficar registrado e não presumido |
