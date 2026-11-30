# 02 — Design

**Verificado em:** `a28f695` (develop, 2026-11-30) · **Comando:** `git rev-parse --short HEAD`

## 1. O que existe hoje (verificado)

| Peça | Onde | Observação |
|---|---|---|
| A tabela | `supabase/baseline.sql:1405-1418` | `id, organization_id, lead_id (not null), contact_id, source_module, source_id, type, payload, metadata, performed_at, created_at, performed_by_user_id`. Mais, por apêndice (migration 0071): `actor_kind`, `actor_agent_id`, `reason`, `evidence`. **Nenhuma coluna de conversa** |
| Policy de leitura | `supabase/baseline.sql:6366` (`crm_lead_activities_select`) | Olha só o **lead** (`fn_can_view_lead`). A T3.3 **não a muda** |
| Trigger de organização | `supabase/baseline.sql:830-845` (`fn_validate_activity_lead_org`), `:3058` (`BEFORE INSERT`) | Confere que o **lead** é da mesma organização (`lead_not_found` 23503, `lead_org_mismatch` 23514). **Não** olha conversa |
| FK de outras tabelas para conversa | `supabase/baseline.sql:3111, 3291, 5246, 7343, 7649, 7679, 10345, 11490, 15212, 19023, 21664` | **Todas simples**: `references conversations(id)`. Nenhuma composta com `organization_id`. `conversations` só tem `pkey` e `conversations_unique_per_contact_session` (`:2168-2181`): **não** tem `unique (id, organization_id)`. **A Q-1 decidiu a FK composta** (§2.1): esta tarefa cria esse índice único e a **primeira** FK composta para `conversations` |
| Realtime | `supabase/baseline.sql:5014` | `crm_lead_activities` está na publicação. Coluna nova **não** muda quem recebe, mas entra no payload do evento |
| Funil de montagem da linha | `lib/leads/activity-emitter.ts:82-109` (`buildLeadActivityRow`) | **Uma** função monta a linha para `emitLeadActivity` (client Supabase) e para `emitAgentActivityForContact` (`lib/leads/agent-activity.ts:37`, `pg.Pool`). É o lugar onde a coluna passa a ser gravada |
| Escritores que **não** passam pelo funil | `lib/ai/handoff/orchestrator.ts:199` (insert direto, client admin), `lib/leads/stage-operations.ts:547` (`stage_changed`, **não conversacional**) | O primeiro precisa gravar a conversa **por conta própria** |
| Escritores em SQL | `supabase/baseline.sql:17794, 18826, 19149, 19617, 20907, 21329` | Tipos `contacts_merged`, `demand_closed` e os da agenda (`appointment_*`). **Nenhum** dos oito tipos conversacionais: não são alcançados |
| Vocabulário | `lib/leads/activity-vocabulary.ts` (`ActivityType`; rótulos exaustivos) | Os oito tipos existem aqui (`followup_scheduled` em `:41`). **Sem `CHECK` no banco, de propósito** (cabeçalho do arquivo e `CLAUDE.md`) |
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
- **Tipos fora dos oito.** A **Q-3** foi decidida (os sete do dono **mais `followup_scheduled`**) com base numa leitura do
  revisor: `send_vetoed` e `promise_unowned` gravam frase pronta, códigos e contagem; `next_action_approved` e `dismissed`
  gravam o texto da proposta, mas a proposta é **por contato, sem conversa** (**pendência conhecida**, não escopo); `note`:
  nenhum emissor achado. **`followup_cancelled`** (`retorno-crm.ts:438`) também grava um motivo em texto livre, e **ninguém
  mediu quem o escreve**: **pendência conhecida**, junto de `next_action_*`. **Os demais tipos de `ActivityType` o revisor não
  olhou**, e esta spec também não: a **T0** os lê antes de congelar a lista.
- O custo do `UPDATE` do backfill, **da criação do índice parcial e do índice único novo em `conversations`** em volume real.
  O número de linhas dos oito tipos numa instalação grande **não foi medido**, e o **modo update** (re-aplicar) da FK composta
  **também não**: o revisor mediu só o install, num `pg15` descartável.
- **Quais dos seis emissores chamam** `registraFalhaDeAtividade` (`lib/leads/activity-write-failure.ts`) quando o insert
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
-- 1) O que a FK composta referencia (a chave primária já é única; o índice só dá o par).
create unique index if not exists conversations_id_organization_id_key
  on public.conversations (id, organization_id);

-- 2) A coluna, sem FK ainda (idempotente: add column if not exists).
alter table public.crm_lead_activities
  add column if not exists conversation_id uuid;

-- 3) A FK composta, só se ainda não existir (um bloco `do`, porque `add constraint` não tem `if not exists`).
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'crm_lead_activities_conversation_fkey') then
    alter table public.crm_lead_activities
      add constraint crm_lead_activities_conversation_fkey
      foreign key (conversation_id, organization_id)
      references public.conversations (id, organization_id)
      on delete set null (conversation_id);
  end if;
end $$;

create index if not exists idx_lead_activities_conversation
  on public.crm_lead_activities (conversation_id) where conversation_id is not null;
```
- **FK composta (Q-1, decisão do dono).** `(conversation_id, organization_id)` referencia `conversations (id, organization_id)`,
  e **é o próprio banco que garante a mesma organização**: conversa de outra organização é recusada (`foreign_key_violation`,
  `23503`) sem gatilho e sem consultar a RLS de ninguém. É a **primeira** FK composta para `conversations` (as onze de hoje
  são simples), e custa um índice único novo numa tabela quente (R-5). **Nomes são proposta**; o do índice e o da constraint
  seguem o padrão do baseline e a T2 confere.
- **`on delete set null (conversation_id)` (Q-2, sintaxe do `pg15`, o nosso piso).** Sem a lista de colunas, o `set null`
  atingiria também `organization_id`, que é `not null`, e apagar a conversa falharia. O revisor mediu num `pg15` descartável
  que apagar a conversa deixa a atividade com `conversation_id` nulo e a organização intacta.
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
  "followup_scheduled", // Q-3, SÓ o caminho da IA (schedule-followup.ts); o do CRM não tem conversa (RF-10)
] as const satisfies readonly ActivityType[];
export type AtividadeDeConversa = (typeof ATIVIDADES_DE_CONVERSA)[number];
/** Os que o compilador obriga a trazer a conversa: todos menos o que tem dois caminhos. */
export type AtividadeQueExigeConversa = Exclude<AtividadeDeConversa, "followup_scheduled">;
```
O tipo `EmitLeadActivityInput` vira uma **união discriminada**: `type: AtividadeQueExigeConversa` **exige** `conversationId:
string`; os demais não o aceitam como obrigatório. **O compilador é o gate dos sete** (precedente: `ACTIVITY_LABELS` é
`Record<ActivityType, string>` exaustivo). O invariante de CA-7 confere que a lista do backfill (SQL) é a mesma que
`ATIVIDADES_DE_CONVERSA`, **os oito**.

**`followup_scheduled` fica de fora do gate do compilador, e isso é decisão do dono (revisão do #158).** O tipo tem **dois**
caminhos: o da IA no atendimento (`schedule-followup.ts`), que grava a conversa e segue a regra da conversa, e o do CRM
(`retorno-crm.ts`, usado pelas ferramentas MCP), que parte de lead ou contato e **não tem conversa**. Uma união por `type` não
consegue exigir a conversa num e dispensá-la no outro. O caminho da **IA** é protegido por **teste próprio** (CA-3, CA-9), e o
aviso de tempo de execução abaixo **não** vale para ele (o caminho do CRM geraria ruído a cada chamada MCP).

**Em tempo de execução** (`buildLeadActivityRow`): um dos **sete** tipos sem `conversationId` **grava a linha mesmo assim** (a
timeline é fire-and-forget e não pode derrubar a operação, `activity-emitter.ts:54`) e emite um **aviso estruturado**
`atividade_conversacional_sem_conversa` com `{ type, source_module }` (nunca o texto). É o laço de retorno: o defeito aparece no
log, não numa conversa de outro setor lida por quem não devia.

### 2.3 A organização é garantida pela FK composta (RF-8)
**Não há mudança em `fn_validate_activity_lead_org`, nem gatilho novo, nem `security definer`, nem `revoke`.** A FK composta
de §2.1 recusa conversa de outra organização (`23503`), e uma FK **não passa pela RLS** de quem insere.

**Por que isto substitui o `security definer` da versão `7fa81ab` (review do #158, decisões de 2026-11-30).** O problema que o
revisor mediu era real: um gatilho que consulta `conversations` roda com o papel de quem insere e esbarra na RLS
(`conversations_select` → `fn_can_view_conversation`). A transferência (`transfer/route.ts`) chama `fn_conversation_assign` e
só **depois** `registrarTrocaDeComando`, que grava a atividade com o client da **sessão**: um `agent` em `own` ou
`own_and_unassigned` já não vê a conversa nesse momento, e o `select` do gatilho voltava vazio (a linha da transferência se
perdia, com `logger.warn`). O pedido original (função `security definer` com `revoke`) foi **do revisor**, que depois
reconheceu não ter considerado a FK composta. Com ela, **o defeito não existe**, e saem a mudança da função, o gatilho em
`UPDATE OF`, o `definer`, o `revoke` e o risco R-8.

**O que o revisor mediu**, com o `baseline.sql` da `develop` num `pgvector/pgvector:pg15` descartável, **com a FK composta**:
a linha da transferência grava como `authenticated` que **não vê** a conversa; conversa de outra organização é recusada;
apagar a conversa deixa a atividade com `conversation_id` nulo e a organização intacta. **Não foi medido**: o tempo de criar
o índice em volume e o modo update. O `release` em modo `own` segue **deduzido** da mesma regra, **não testado**: a T1 o mede.

**Consequência para o backfill (§2.4):** como a FK é composta, o `UPDATE` que grava a conversa só pode gravar **o par que
existe**; a condição "mesma organização" do backfill continua necessária (a FK recusaria, e o `UPDATE` inteiro cairia).
A coluna `organization_id` da atividade **não muda** nunca por causa disto.

### 2.4 O backfill (RF-3, RF-4)
Três `UPDATE`s, **em ordem de confiança**, cada um com `where conversation_id is null and type = any(<os oito>)`, e cada um
resolvendo a conversa **só se ela existir e for da mesma organização**:

| # | Origem | Casa quando |
|---|---|---|
| 1 | `payload->>'conversation_id'` | é um uuid (regex) **e** existe `conversations(id)` na mesma `organization_id` |
| 2 | `source_id` | `source_module in ('human-handoff', 'escalacao.retomada', 'inbox.comando')` **e** existe `conversations(id)` na mesma organização |
| 3 | `job_queue` do `ai_turn` | `type = 'ai_turn'` **e** `job_queue.id = source_id` **e** `job_queue.payload->>'conversation_id'` é uuid de conversa da mesma organização |

- **`followup_scheduled` não é alcançado por nenhuma das três origens, e o histórico dele tem DUAS populações que o backfill
  não toca** (decisão do dono, revisão do #158). **Caminho da IA** (`schedule-followup.ts:172-179`): `sourceId: null` e o
  `payload` só tem `retorno_id`, `quando` e `prometido_para`; o histórico fica `null`, **conversacional sem origem**, e vale
  **só `manager`+**, como o `ai_turn` expurgado (R-4). **Caminho do CRM** (`retorno-crm.ts:300-309`): `sourceId:
  input.alvo.leadId`, sem conversa por natureza; **segue a regra do lead**. **O que as separa, inclusive no histórico, é o
  `source_id`**: nulo na IA, o id do lead no CRM. Isto é **contrato para a T4b**: ela **não decide só pelo `type`**. Lido no
  código, **não executado**; o CA-9 o prova com teste. Só as linhas **novas** do caminho da IA terão a conversa, pelo emissor
  (§2.5). Um futuro chamador que grave o tipo sem `source_id` e sem conversa cai no lado **fechado** (`manager`+).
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
| `schedule-followup.ts:172` (`followup_scheduled`, **o sexto**, Q-3) | chama `emitAgentActivityForContact` **sem** conversa, e o `ids` da função (`tenantId`, `leadId`, `agentId`) **não a carrega**: o chamador passa a informá-la (`ids.conversationId`). **A T0 lê o chamador** e confirma que a conversa está no escopo dele |

**O segundo escritor do mesmo tipo está decidido: fora.** `lib/followup/retorno-crm.ts:392` (`agendaRetornoNoCrm`, usado
pelas ferramentas MCP) grava `followup_scheduled` por `registraAtividade`, a partir de lead ou contato, **sem conversa**. Pela
decisão do dono, **não** grava a conversa e **segue a regra do lead** (RF-10). **Não muda nesta tarefa**; o CA-9 prova que o
`source_id` dele (o id do lead) continua distinguindo-o do caminho da IA. Os **seis** emissores seguem sendo seis.

`AgentActivityInput` (`agent-activity.ts`) e `EmitLeadActivityInput` ganham o campo; `buildLeadActivityRow` o grava como
`conversation_id`, e o `insert ... values` de `agent-activity.ts:95` ganha a coluna. **`payload.conversation_id` e `source_id`
não mudam** (RNF-1): quem lê o payload continua funcionando. A coluna passa a ser a **fonte da verdade**; a duplicação do
payload é dívida declarada e não é paga aqui.

### 2.6 O apêndice do `baseline.sql` (RF-9)
Bloco rotulado `-- ---- crm_lead_activities.conversation_id (migration 0NNN) ----`, **no fim do arquivo, depois do que já
estiver lá** e **acima do bloco de varredura anon** (como manda a issue #67). Conteúdo, **nesta ordem**: o índice único em
`conversations`, a coluna, a FK composta (bloco `do`), o índice parcial e os três `UPDATE`s de §2.4. A FK vem **antes** do
backfill, que só grava pares que existem. Tudo `if not exists` / `where conversation_id is null`. **Nenhuma função, gatilho
ou grant.**
Validar num `pgvector/pgvector:pg15` descartável, **install** (`ON_ERROR_STOP=1`) e **update** (re-aplicar sem a flag).

### Alternativas recusadas
| Alternativa | Por que não |
|---|---|
| Gravar o **`department_id`** na atividade | Congela o setor no momento da emissão. A conversa muda de setor (transferência) e a atividade ficaria no setor antigo. É o que a decisão F6-2 já recusou |
| Derivar a conversa por `source_id` **sozinho** (opção (c) da pergunta 2) | `source_id` é `uuid` sem tabela declarada: para `ai_turn` é o job, e para os módulos de agenda e CRM é outra coisa. Só vale por módulo, como em §2.4 |
| Esconder **categorias de tipo** sem olhar a conversa (opção (b)) | Esconde atividade do próprio dono do atendimento. Recusada pelo dono |
| FK **simples** + gatilho de organização (a proposta da versão `03e300e`) | **Recusada pela Q-1.** O gatilho consulta `conversations` sob a RLS de quem insere e faz sumir a linha da transferência (§2.3) |
| `security definer` + `revoke` no gatilho (a versão `7fa81ab`) | **Superada pela Q-1**: com a FK composta não há gatilho, e portanto nada a elevar nem a revogar |
| `CHECK (type not in (…) or conversation_id is not null)` | Quebra o `update.sh` do clone com atividade legada, e a coluna `type` é de vocabulário aberto (`CLAUDE.md`) |
| **Trigger no banco** que preenche a conversa sozinho | Trigger não conhece a conversa do `ai_turn` (o job é a única pista) e esconderia o esquecimento do emissor em vez de reprová-lo |
| Migrar o `orchestrator` para o funil já nesta tarefa | Muda ator e `metadata` da linha de handoff; escopo maior que "só grava" |
| Backfill pela "conversa mais recente do contato" | É palpite: mostraria a atividade à equipe errada. O que não tem origem fica `null` |

## 3. Contratos
Os **nomes são proposta**.

```ts
// lib/leads/activity-vocabulary.ts (a alterar)
export const ATIVIDADES_DE_CONVERSA: readonly [...];   // os oito (backfill, T4b)
export type AtividadeDeConversa; export type AtividadeQueExigeConversa;   // os sete, sem followup_scheduled

// lib/leads/activity-emitter.ts (a alterar)
type EmitLeadActivityInput =
  | (Base & { type: AtividadeQueExigeConversa; conversationId: string })  // obrigatório: não compila sem
  | (Base & { type: "followup_scheduled"; conversationId?: string })      // dois caminhos: a IA informa, o CRM não
  | (Base & { type: Exclude<ActivityType, AtividadeDeConversa>; conversationId?: never });
interface LeadActivityRow { /* … */ conversation_id: string | null }

// lib/leads/agent-activity.ts (a alterar): AgentActivityInput herda a mesma união; o insert grava a coluna
```
Migration (`supabase/migrations/<ts>_0NNN_atividade_diz_a_conversa.sql`) e o apêndice do `baseline.sql` (§2.6). Regenerar
`lib/database.types.ts`. Linha no `MANIFEST.md`.

## 4. Dados
- **Schema:** **uma coluna** nulável, **um índice** parcial e **uma FK composta** em `crm_lead_activities`, mais **um índice
  único** `(id, organization_id)` em `conversations`. **Nenhuma** tabela nova, função, gatilho, policy ou **grant**.
- **Quem já instalou:** o `update.sh` aplica o baseline **antes** de subir a imagem nova (`update.sh:149` e `:265`). Uma
  imagem **antiga** sobre o banco novo segue funcionando (coluna nulável, `agent.sh` reverte a imagem e nunca o banco).
- **Dados existentes:** o backfill é parte da migration e do apêndice. A FK composta é criada **antes** dele, sobre uma coluna
  nova toda `null` (uma FK não valida `null`), então não há dado legado que a reprove; e o backfill só grava pares existentes.

## 5. Rastreabilidade
| Requisito | Onde é atendido |
|---|---|
| RF-1 | §2.1 |
| RF-2 | §2.5 |
| RF-3, RF-4 | §2.4 |
| RF-5 | §2.4 (`type = any(<os oito>)`) |
| RF-6 | §2.2; §2.1 (sem `CHECK`) |
| RF-7 | §2.2 (união discriminada dos sete; aviso em `buildLeadActivityRow`; `followup_scheduled` fora do gate) |
| RF-10 | §2.4 (as duas populações, separadas por `source_id`), §2.5 |
| RF-8 | §2.1 e §2.3 (FK composta) |
| RF-9 | §2.4 (idempotente) e §2.6 |
| RNF-1 | §2.5 (payload e `source_id` não mudam); §4 |
| RNF-2 | §2.4 (três instruções, nenhum laço) |

## 6. Living System Checklist
(`docs/doctrine/sistema-vivo.md`) — cada resposta nomeia o artefato concreto.
- **Entrada e saída:** entrada = os seis emissores de §2.5, que passam a informar a conversa; saída = a coluna
  `crm_lead_activities.conversation_id`. **Consumidor real:** **nenhum em produção nesta tarefa**; o primeiro é a **policy da
  T4b** (e a composição da T3.5). Peça sem consumidor entre os dois PRs é o anti-pattern nº 3 do `CLAUDE.md`: o risco R-1 o
  declara, e a **T4b é a próxima da fila depois da T3**. A coluna já é lida por **CA-1/CA-7** (invariantes).
- **Emite atividade/log:** o aviso `atividade_conversacional_sem_conversa` (§2.2), com tipo e módulo, nunca texto. A atividade
  em si **já** aparece na linha do tempo.
- **Aparece na tela:** **não nesta tarefa**: a coluna não é exibida. O efeito aparece na T4b.
- **Porta na navegação (`lib/navigation/registry.ts`):** não se aplica (não cria tela).
- **Mecanismo anti-morte:** o **compilador** (união discriminada, §2.2) reprova emissor novo dos **sete** tipos sem conversa;
  o **teste do caminho da IA** (CA-3, CA-9) cobre `followup_scheduled`, que o compilador não alcança; e o **invariante de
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
| R-4 | O `ai_turn` histórico fica quase todo `null` (job expurgado) | **É o desenho**: vira `manager`+. A proporção real **não foi medida**. **Condição da Q-5 (decisão do dono):** seguir sem medir agora, e **medir antes de ligar a regra de setor** (`settings.department_isolation.enabled`); se for alta, o dono decide se isso basta (a T3.2 (iv) existe para isso) |
| R-5 | O `UPDATE`, o índice parcial e **o índice único novo em `conversations`** (tabela quente, com escrita a cada mensagem) travam ou encarecem em instalação grande | Só linhas dos oito tipos no `UPDATE`; **nada disto foi medido em volume**, nem o modo update. Se a medição mostrar custo, o backfill vira lote; o índice único é a escolha da Q-1 e só se reverte por nova decisão |
| R-6 | Conflito de número e de fim do `baseline.sql` com outra migration que entre antes (o #156, `0244`, já entrou) | Número = o próximo livre no PR (hoje a `0245`); apêndice **depois** do que estiver no fim; `git fetch` e merge da `develop` antes (higiene de branch) |
| R-7 | Tipo conversacional fora dos oito | **Q-3 decidida** (os sete mais `followup_scheduled`). `next_action_approved`/`dismissed` ficam fora e são **pendência conhecida** (a proposta é por contato, sem conversa), **e `followup_cancelled` também** (motivo em texto livre, ninguém mediu quem o escreve); a T0 lê os tipos que ninguém olhou. A constante é uma só e ampliá-la é uma linha |
| R-8 | *(removido: era o efeito do `security definer` na consulta ao lead, que a Q-1 elimina)* | Sem gatilho novo, o gatilho de lead segue como está |
| R-9 | A T4b decidir `followup_scheduled` só pelo `type` esconderia de quem vê o lead as linhas do caminho do CRM (sem conversa por natureza), ou liberaria as da IA | **Decidido (RF-10):** a separação é o `source_id` (nulo na IA, id do lead no CRM). O CA-9 prova que os dois emissores gravam essas marcas, e o contrato para a T4b está em §2.4. **A T4b precisa de teste que a use**; esta spec só garante que a marca existe |
