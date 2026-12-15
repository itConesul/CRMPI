# 02 — Design

**Verificado em:** `7e194be6d` · **Comando:** `git rev-parse --short HEAD`

## 1. O que existe hoje (verificado)
| Peça | Onde | Observação |
|---|---|---|
| Departamentos e membros | `supabase/migrations/20261125120000_0239_departamentos_estrutura.sql` | `departments`, `department_members`, `conversations.department_id`. FKs compostas por `organization_id`; setor com conversa não apaga (NO ACTION). |
| Visibilidade de conversa | migrations 0253 e 0257, `fn_can_view_conversation(org, assigned, department_id)` | Admin da plataforma, `manager` e `admin` veem tudo; `viewer` e `agent` dependem de interruptor + membro do setor + `visibility_mode`. Papel lido uma vez (`offset 0`). |
| Interruptor de setor | `organizations.settings.department_isolation.enabled` | Só o booleano `true` liga. Desligado de fábrica. |
| Visibilidade de card | `fn_can_view_lead(org, owner)` (0036) e políticas `crm_leads_*` | **Sem funil, sem setor.** `viewer`/`manager`/`admin` veem tudo; `agent` pelo `visibility_mode`. Filhos (`crm_lead_activities`, `crm_lead_links`) herdam por `EXISTS` no lead (0042). |
| Visibilidade de funil | `tenant_isolation_crm_pipelines_all` | Organização inteira. Etapas idem. |
| Visibilidade de contato | `tenant_isolation_contacts_all` | Organização inteira. Único por `(organization_id, cpf_hash)` onde não mesclado (`uniq_contacts_org_cpf`). |
| Escopo de escrita do agente | `ai_agent_versions.pipeline_ids uuid[]` (0125) | Vazio = nenhum funil. Escopo de ESCRITA; leitura não é filtrada. |
| Agente ↔ número | `ai_agent_versions.channel_session_id` (FK para `channel_sessions`) | Um número por versão. |
| Número | `channel_sessions` | **Sem `department_id`.** (#135 aberta.) |
| Funil de entrada | `lib/leads/nascimento-do-lead.ts` | Hoje é o `crm_pipelines.is_default` da organização (único, `uniq_crm_pipelines_org_default`); etapa é a de menor `position` não arquivada. |
| Motor de automação | `lib/automation/engine.handler.ts:9` | Escuta `lead.created`, `lead.stage_changed`, `message.received`, `lead.tag_added`, `contact.tag_added`. **Não** escuta `lead.won/lost/assigned`. |
| Anti-laço atual | `lib/automation/engine.ts` (`caused_by_rule`, `requestId` com prefixo `rule:`) | Evento causado por regra é pulado: profundidade 1. |
| Desfecho | `lib/leads/encerramento.ts` | `fn_crm_lead_close_on_stage` muda o status e o trigger grava `lead.won`/`lead.lost` no `event_log`. |
| Ação de lead | `lib/automation/actions/create-or-move-lead.ts` | Recusa mover para funil diferente do atual (`cross_pipeline_move_not_allowed`). Cria via `createLeadHandler`. |
| Ator de visibilidade na API/MCP | `lib/visibilidade/regra.ts`, `lib/mcp/alcance-do-token.ts` (0252) | `AtorDeVisibilidade` (`usuario`/`token`/`sistema`); token tem `department_scope` `organization`/`departments` + `api_token_departments`. Agente nativo é `sistema`. |
| Varredura anon | fim do `baseline.sql` | O bloco "VARREDURA anon" é o ÚLTIMO; apêndice novo entra antes dele (`tests/unit/varredura-anon-e-o-ultimo-bloco.test.ts`). |

**NÃO VERIFICADO** (a primeira tarefa de cada PR afetado verifica antes de escrever código):
1. Se `crm_pipelines` e `crm_stages` têm `unique (id, organization_id)` (as FKs compostas precisam). Se não, a migration do PR3 cria.
2. ~~O `entity_kind` do trigger~~ **MEDIDO no PR0 (#265): `'lead'`**, não `'crm_lead'` (o trigger `fn_emit_event_on_lead_change` chama `fn_log_event`, que deriva o `entity_kind` do prefixo do evento; os eventos emitidos pelos handlers da aplicação usam `'crm_lead'`). Comando: `bash scripts/test-db.sh tests/invariants/automation-gatilhos-de-desfecho.test.ts` (o teste "MEDIÇÃO" falha se o trigger mudar). Efeito: `EXPECTED_ENTITY_KIND` usa `'lead'` para `lead.won/lost/assigned`. Esses eventos também não carregam `caused_by_rule`, o que motivou o disjuntor de rajada por negócio (`lib/event-log/rajada.ts`).
3. As tabelas de nota interna, nota de contato, consentimento, atividade de contato e notificação, e a coluna que as liga a conversa/lead/contato. A regra desta spec é "herda do pai"; o inventário (primeira tarefa do PR4) lista cada uma, como `67-t3-6-mcp-com-departamento/06-inventario-t0.md`.
4. Se `api_tokens` tem dono (usuário). Define a pergunta Q-9.
5. Custo das funções novas em tabelas grandes (RNF-2): `EXPLAIN` num banco com volume antes de ligar o interruptor.

## 2. Decisão de design
Duas ideias:

1. **Alcance em camadas, decidido por funções de banco `security definer`.** Cada objeto tem UMA função que decide, e todo `SELECT` e toda rota admin passa por ela. Os níveis: *unidade → departamento → funil → card → contato*. O papel decide como se entra:
   - `admin` e plataforma: entram em tudo.
   - `manager`: entra pela **unidade** (`manager_units`) e dali vê tudo para baixo.
   - `agent`: entra pelo **funil** (`user_pipeline_access`) para card; pelo **departamento** (`department_members`) para conversa; e pelo **vínculo** (card ou conversa visível) para contato.
2. **Tudo atrás de um interruptor novo, desligado de fábrica:** `organizations.settings.unit_access.enabled`. Desligado, as funções novas devolvem o que as de hoje devolvem. Ligá-lo exige `department_isolation` já ligado (a regra "só quem é do departamento vê a conversa" é pré-requisito, D8) e passa pelo assistente da §7.

O funil de entrada mora no **número** (`channel_sessions`), não no agente (justificativa pela DIRC em §3.5). A passagem A→B é uma **ação do motor de automação já existente**, com tabela de ligação para idempotência (§6).

### Alternativas recusadas
| Alternativa | Por que não |
|---|---|
| Duas organizações (uma por empresa) | Decidido em D1: base única de clientes. Compartilhar contato entre organizações quebra a doutrina de multi-tenancy. |
| `department_id` em `crm_leads` | Duplicaria o que o funil já diz (DIRC "Integrar"): o departamento do card é o do funil. Duas verdades divergem quando o funil muda de departamento. Vira JOIN/`EXISTS`, com índice. |
| Filtro só na API, sem RLS | A API não alcança a RLS e rota com client admin contorna; é o defeito que a T4b da #67 fechou. A regra é do banco; a API repete. |
| Acesso a funil por grupo ou papel customizado | A decisão D4 é "pessoa a pessoa". Grupos só se o dono pedir (fora de escopo). |
| Funil de entrada em `ai_agent_versions` | Número sem agente também gera lead (`nascimento-do-lead`). A versão do agente é versionada e publicada; o destino do lead não deve mudar porque se publicou prompt novo. Ver §3.5. |
| Regra A→B como campo na etapa "ganho" | Segundo lugar para uma verdade que `automation_rules` já guarda; perde a aba Atividade e o log do motor (inv. 3 do Sistema Vivo). |
| Reaproveitar `visibility_mode` para unidade | `visibility_mode` decide o que o atendente vê DENTRO do que já alcança (dele, dele+fila, tudo). Unidade/funil decide o que ele ALCANÇA. Misturar cria 3×3 estados que ninguém prova. As duas condições se somam (AND). |

## 3. Dados
Toda mudança é migration versionada `<ts>_<NNNN>_<slug>.sql` + apêndice idempotente no `baseline.sql` (antes do bloco de varredura anon) + linha no `MANIFEST.md`. Função nova em `public`: `revoke execute ... from public, anon; grant execute ... to authenticated, service_role` (as DUAS origens, regra 9 do CLAUDE.md). Os `NNNN` saem em cada PR (a última hoje é a 0258).

### 3.1 Tabelas e colunas novas
| Objeto | Colunas e restrições | DIRC |
|---|---|---|
| `organization_units` | `id`, `organization_id` (FK `organizations` cascade), `name text check (length(btrim(name)) between 1 and 60)`, `created_at`, `updated_at`; `unique (id, organization_id)`; índice único `(organization_id, lower(btrim(name)))` | **Duplicar**: a unidade vive aqui; ninguém mais a guarda. |
| `departments.unit_id` | `uuid` nullable; `foreign key (unit_id, organization_id) references organization_units (id, organization_id)` **NO ACTION**; índice `(organization_id, unit_id)` | **Integrar**: FK. Nullable para dado antigo (falha aberta). Apagar unidade com departamento falha (23503 → 409 `unit_not_empty`), como a 0239. |
| `crm_pipelines.department_id` | `uuid` nullable; `foreign key (department_id, organization_id) references departments (id, organization_id)` NO ACTION; `unique (id, department_id)` (para a FK da entrada, §3.5); índice `(organization_id, department_id)` | **Integrar**. A unidade do funil é DERIVADA (`departments.unit_id`); nunca gravada no funil (**Calcular**). |
| `user_pipeline_access` | `organization_id`, `pipeline_id`, `user_id`, `granted_by uuid`, `created_at`; `primary key (pipeline_id, user_id)`; FK composta `(pipeline_id, organization_id)` → funil `on delete cascade`; FK composta `(organization_id, user_id)` → `user_organizations` `on delete cascade`; índice `(organization_id, user_id)` | **Integrar**: relação N:N. É o `user_pipeline_access` que o PRD-01 deixou para quando um cliente real pedisse. |
| `manager_units` | `organization_id`, `unit_id`, `user_id`, `granted_by`, `created_at`; `primary key (unit_id, user_id)`; FKs compostas como acima | **Integrar**: N:N gerente↔unidade. |
| `channel_sessions.department_id` | `uuid` nullable; FK composta `(department_id, organization_id)` → `departments`; NO ACTION | **Integrar**. Entrega o que a #135 pede. |
| `channel_sessions.entry_pipeline_id`, `entry_stage_id` | `uuid` nullable. **`foreign key (entry_pipeline_id, department_id) references crm_pipelines (id, department_id)`**: o funil de entrada É do departamento do número, por constraint (MATCH SIMPLE: sem departamento, sem checagem; dado antigo segue valendo). `foreign key (entry_stage_id, entry_pipeline_id) references crm_stages (id, pipeline_id)`. `check (entry_pipeline_id is null or department_id is not null)`. **Exceção da decisão D9: não há.** A passagem entre departamentos é a regra A→B. | **Referenciar**: ponteiros. |
| `crm_lead_handoffs` | `id`, `organization_id`, `rule_id uuid` (FK `automation_rules`), `source_lead_id`, `target_lead_id` (FKs compostas → `crm_leads`), `contact_id`, `created_at`; **`unique (organization_id, rule_id, source_lead_id)`**; índices em `source_lead_id` e `target_lead_id` | **Integrar**: o vínculo A↔B. Não duplica contato nem dados do card; só liga. A idempotência (§6) é esta constraint. |
| `organizations.settings.unit_access` | jsonb `{ "enabled": false }` (ausente = desligado) | **Duplicar** deliberado, no padrão de `department_isolation`: um booleano de configuração. |
| Índices de apoio | `crm_leads (organization_id, contact_id)`, `conversations (organization_id, contact_id)` e `crm_leads (organization_id, pipeline_id)`, se ainda não existirem (medir) | Para os `EXISTS` de `fn_can_view_contact` (RNF-2). |

Nenhuma coluna de departamento ou unidade em `crm_leads`, `contacts`, `messages` ou `crm_stages`: tudo é derivado por JOIN (Calcular).

### 3.2 Funções de banco
Todas `language sql stable security definer set search_path = public`, papel lido UMA vez com `offset 0` (lição da 0257).

```
-- contexto do ator, lido uma vez por linha
papel  := fn_user_role_in_org(p_org)                              -- null = fora da organização
ligado := organizations.settings.unit_access.enabled = true       -- só o booleano true liga
```

**`fn_can_view_pipeline(p_org, p_pipeline) returns boolean`**
```
se fn_is_platform_admin()          -> true
se papel é null                    -> false
se NÃO ligado                      -> true               -- comportamento de hoje (organização inteira)
se papel = 'admin'                 -> true
dept := crm_pipelines.department_id
se papel = 'manager':
    se dept é null                 -> true               -- funil legado: falha aberta
    unit := departments.unit_id(dept)
    se unit é null                 -> true               -- departamento legado: falha aberta
    retorna EXISTS(manager_units onde unit_id = unit e user_id = auth.uid())
se papel em ('agent','viewer')     -> EXISTS(user_pipeline_access onde pipeline_id = p_pipeline e user_id = auth.uid())
                                      -- viewer: ver Q-5
```

**`fn_can_view_lead(p_org, p_owner, p_pipeline) returns boolean`** (sobrecarga de 3 argumentos. A de 2 argumentos permaneceu no mesmo PR e foi descartada depois, na migration 0272, como a 0253 fez com `fn_can_view_conversation`; hoje a de 3 é autossuficiente)
```
se NOT fn_can_view_pipeline(p_org, p_pipeline) -> false
retorna <regra de hoje de fn_can_view_lead(p_org, p_owner)>       -- visibility_mode, dono, papel
```

**`fn_can_view_conversation(p_org, p_assigned, p_department)`** (mesma assinatura; ganha um degrau)
```
-- tudo o que a 0257 faz permanece, e antes do 'true' do manager:
se ligado e papel = 'manager' e p_department não é null:
    unit := departments.unit_id(p_department)
    se unit não é null e NÃO EXISTS(manager_units ... unit) -> false
```

**`fn_can_view_contact(p_org, p_contact) returns boolean`**
```
se fn_is_platform_admin()          -> true
se papel é null                    -> false
se NÃO ligado                      -> true               -- hoje
se papel = 'admin'                 -> true
se EXISTS(crm_leads l onde l.organization_id = p_org e l.contact_id = p_contact
          e fn_can_view_lead(l.organization_id, l.owner_user_id, l.pipeline_id))  -> true
se EXISTS(conversations c onde c.organization_id = p_org e c.contact_id = p_contact
          e fn_can_view_conversation(c.organization_id, c.assigned_to_user_id, c.department_id)) -> true
se NOT EXISTS(card ou conversa deste contato)            -> papel = 'manager'   -- contato órfão; agent não vê (Q-6)
senão                              -> false
```

**`fn_contact_exists_by_document(p_org, p_cpf_hash) returns boolean`**: devolve **só** `exists(...)`, sem id, sem nome. Recebe o hash (a API já normaliza e calcula o hash, como em `cpf_hash`), nunca o documento em claro. É a única porta do atendente para "este cliente já existe" fora do alcance (RF-8).

**`fn_manager_units(p_org) returns setof uuid`** e **`fn_user_pipeline_ids(p_org) returns setof uuid`**: leitura para a API montar o filtro em lote (lista de funis visíveis ao ator) sem N chamadas. Mesma regra; devolvem conjunto.

### 3.3 Políticas (RLS)
| Tabela | Mudança |
|---|---|
| `crm_pipelines` | `SELECT`: `fn_can_view_pipeline(organization_id, id)`. Escrita: só `admin` (`manager` da unidade só se o dono quiser; Q-7). A policy `tenant_isolation_crm_pipelines_all` é dropada e re-expressa por comando (a armadilha do USING OR-ado, lição G4-01 da 0042). |
| `crm_stages` | `SELECT`: herda do funil (`EXISTS`). |
| `crm_leads` | `SELECT`, `INSERT`, `UPDATE`, `DELETE`: trocam `fn_can_view_lead(org, owner)` por `fn_can_view_lead(org, owner, pipeline_id)`. |
| `crm_lead_activities`, `crm_lead_links` | Já herdam do lead por `EXISTS` (0042): trocam a chamada para a sobrecarga nova. |
| `contacts` e filhos por `contact_id` | `SELECT`: `fn_can_view_contact(organization_id, id)` (ou `contact_id` nos filhos). **Escrita por agente:** criar é permitido (precisa cadastrar cliente novo); atualizar só se `fn_can_view_contact`. |
| `conversations`, `messages` e derivados | Já usam `fn_can_view_conversation`: ganham o degrau do gerente sem tocar nas policies. |
| `organization_units`, `manager_units`, `user_pipeline_access` | `SELECT`: membro lê as próprias linhas; `manager` e `admin` leem todas. Escrita só `admin`. Padrão de `departments` e `department_members` da 0239. |
| `crm_lead_handoffs` | `SELECT`: se o ator vê o card de origem OU o de destino. Escrita só `service_role`. |

### 3.4 Interruptor e migração de quem já instalou
- `unit_access.enabled` ausente = **desligado**. Toda função começa por esse teste e devolve o resultado de hoje.
- **Dado antigo falha aberto:** departamento sem unidade, funil sem departamento, número sem departamento e contato sem card nem conversa (para manager) continuam visíveis a quem os via. Nenhum `UPDATE` automático na migration (sem backfill; mesma decisão da 0239).
- O `update.sh` re-aplica o baseline sem `ON_ERROR_STOP`: todo `add column`, `create table` e `create or replace` é idempotente, e nenhuma constraint nasce sobre dado que pode violá-la. As colunas nascem nulas, então a validação passa. FKs em tabelas de tráfego ao vivo (`conversations`, `channel_sessions`) usam `NOT VALID` + `VALIDATE`, como a 0239.
- Nenhuma edição de `.env`, compose ou arquivo. O assistente da §7 é a única forma de ligar.

### 3.5 Onde mora o funil de entrada (D9), pela DIRC
**No número (`channel_sessions`).**
- **Integrar:** o departamento já mora no número (D8) e o funil de entrada é do departamento do número. Guardar o funil num segundo lugar (o agente) exigiria dois ponteiros coerentes. Com a FK composta `(entry_pipeline_id, department_id)` o banco garante a coerência; no agente seria teste, não constraint.
- **Calcular:** o agente já aponta para o número (`ai_agent_versions.channel_session_id`), então HERDA a entrada pelo número, sem campo próprio.
- Número sem agente também gera lead (`lib/leads/nascimento-do-lead.ts`): a entrada vale para os dois.
- `pipeline_ids` do agente (escopo de escrita, 0125) continua sendo onde ele pode mexer; a entrada do número tem de estar nela, e a publicação do agente avisa se não estiver (§7).

Resolução do funil de entrada de um lead: `canal.entry_pipeline_id` → senão `is_default` da organização (hoje) → senão aviso na Central. Etapa: `canal.entry_stage_id` → senão a de menor `position` não arquivada.

## 4. Regra de visibilidade completa (papel × objeto)
Com `unit_access` **ligado**. Desligado, vale o comportamento de hoje.

Legenda: **Tudo** = sem restrição de unidade/funil · **Unid.** = só das unidades em `manager_units` (mais dado legado sem unidade) · **Func.** = só dos funis em `user_pipeline_access` · **+VM** = e o `visibility_mode`/dono que já existe · **+Setor** = e a regra de departamento da #67.

| Objeto | Plataforma / `admin` | `manager` | `agent` | `viewer` (Q-5) |
|---|---|---|---|---|
| Unidade (ler) | Tudo | As dele | Só a do próprio contexto (sem lista) | Idem agent |
| Departamento (ler) | Tudo | Os das unidades dele | Os dos quais é membro | Idem agent |
| Funil e etapas | Tudo | Funis dos departamentos das unidades dele | **Func.** | **Func.** |
| Card (`crm_leads`) | Tudo | Unid. | **Func.** +VM | **Func.**, só leitura |
| Atividades e vínculos do card | Tudo | herda do card | herda do card | herda do card |
| Conversa | Tudo | Unid. (departamento da conversa) | Regra da #67: **+Setor** +VM e dono | Regra da #67 |
| Mensagem | herda da conversa | herda | herda | herda |
| Nota interna da conversa | herda da conversa (migration 0244) | herda | herda | herda |
| Contato | Tudo | pelo vínculo na unidade dele + órfãos | pelo vínculo (card em funil liberado que ele vê, ou conversa que ele vê). Órfão: não (Q-6) | pelo vínculo |
| Dados do contato achado por CPF/CNPJ fora do alcance | Tudo | só "já existe" | só "já existe" | só "já existe" |
| Métricas e relatórios | Tudo | Unid. | só o que ele vê | só o que ele vê |
| Busca global | Tudo | Unid. | só o que ele vê | só o que ele vê |
| Notificação / Central | Tudo da organização | itens da unidade dele | itens que ele vê na entrega E na leitura | idem |
| Token de API / MCP | token `organization`: tudo | token `departments`: funis e cards dos departamentos listados | idem | idem |
| Configurar unidades, ligações, acessos | `admin` | **não** (Q-7) | não | não |

Notas de leitura:
- **Notificação:** o aviso carrega referência a card ou conversa. O destinatário só recebe e só lê se, **na hora**, a função de visibilidade do alvo for verdadeira. Perder acesso tira o aviso da lista dele (a linha continua no banco).
- **Métricas:** `fn_attendant_metrics` é `security invoker` (0037); a RLS nova a escopa sozinha. Painéis que usam client admin filtram pela mesma função (inventário do PR5).
- **Token (0252):** carrega departamentos, não pessoa. Funil visível ao token = funil cujo departamento está no alcance dele (ou token `organization`). Token nunca excede o criador (Q-9).
- **Agente de IA nativo** é `sistema` (`ATOR_DO_RUNTIME_NATIVO`): sem restrição de leitura; escrita só em `pipeline_ids` (inalterado).

### 4.1 Contatos: banco, API e MCP
- **Banco:** `contacts_select` por `fn_can_view_contact`. Filhos por `contact_id` (consentimento, notas de contato, atividades) herdam por `EXISTS`. Índices em §3.1.
- **API REST:** `GET /api/v1/contacts` e `/{id}` filtram pelo ator (`lib/visibilidade` ganha `podeVerContato`). Busca ou criação por documento já existente fora do alcance respondem **`409 contact_exists_out_of_scope`** com corpo só `{ error: { code, message } }`, sem `details` e sem id. O `23505` do índice `uniq_contacts_org_cpf` é traduzido para esse contrato único no handler.
- **MCP:** a ferramenta de busca de contato aplica a mesma regra; a busca por documento devolve `{ exists: true }` e nada mais. Token `departments` vê contato se houver card ou conversa nos departamentos do token. Atualiza `lib/mcp/alcance-dos-retornos.ts`.
- **Mesclagem (`is_merged_into`):** o contato mesclado herda os vínculos do destino; a função usa o destino.

## 5. Contratos de API
| Rota | Papel | Corpo | Notas |
|---|---|---|---|
| `GET/POST /api/v1/units` · `PATCH/DELETE /api/v1/units/{id}` | `admin` | `{ name }` | DELETE: 409 `unit_not_empty`. Audit. |
| `PATCH /api/v1/departments/{id}` | `admin` | `+ unit_id` | Estende a rota da #67. |
| `PATCH /api/v1/pipelines/{id}` | `admin` | `+ department_id` | Funil com cards: permitido; cards acompanham (derivado) e a mudança gera aviso (§8). |
| `GET/PUT /api/v1/pipelines/{id}/access` | `admin` | `{ user_ids: uuid[] }` | `PUT` substitui o conjunto, atômico. Só usuários da organização. Audit com antes e depois. |
| `GET/PUT /api/v1/users/{id}/units` | `admin` | `{ unit_ids: uuid[] }` | Só para papel `manager`. |
| `PATCH /api/v1/channels/{id}` | `admin` | `+ department_id`, `entry_pipeline_id`, `entry_stage_id` | Valida coerência e responde 422 legível antes de o banco recusar. |
| `POST /api/v1/automation-rules` | `manager`+ com alcance de A e B | `trigger_event ∈ {lead.won, lead.lost, lead.assigned}`; ação `handoff_to_pipeline { pipeline_id, stage_id, on_owner: "none"|"keep"|"fixed", owner_user_id? }` | Valida ciclo (§6). |
| `GET /api/v1/contacts?document=` | `agent`+ | — | Ver §4.1. |
| `PATCH /api/v1/organization/unit-access` | `admin` | `{ enabled }` | Ligar exige `department_isolation` ligado e a pré-visualização (§7). Audit. |

Todas com Zod, `ok()/fail()`, `organization_id` do ator, nunca do corpo.

## 6. A regra "ganho em A cria card em B"
**Peça 1 (primeira tarefa, sem schema):** `automationRulesHandler.events` ganha `lead.won`, `lead.lost` e `lead.assigned`; `EXPECTED_ENTITY_KIND` ganha as três entradas (valor medido na T0); `buildContext` monta lead + contato para esses eventos. Regras que o usuário já criou com esses gatilhos passam a rodar: **é mudança de comportamento visível** (hoje nunca disparam), então vem com fragmento `.changes/` `capacidade_nova`, e a tela de regras avisa quando existe regra antiga com esses gatilhos.

**Peça 2:** ação `handoff_to_pipeline` (`lib/automation/actions/handoff-to-pipeline.ts`), irmã de `create-or-move-lead`, reusando `createLeadHandler`. Passos, todos numa única RPC `security definer` `fn_handoff_lead` (uma transação):
1. Lê o card de origem; recusa se o evento não bate com o gatilho da regra (defesa).
2. Cria o card em B/etapa configurada com `contact_id` do card de A, `source = 'handoff'`, `source_metadata = { source_lead_id, rule_id }`. Dono por `on_owner`: `null` | `keep` (só se o dono tem acesso a B; senão `null` + aviso) | usuário fixo.
3. Insere em `crm_lead_handoffs`.
4. Grava `handoff_created` na timeline dos DOIS cards (A: "passou para <funil B>"; B: "veio do funil A").
Como é uma transação, não existe card sem vínculo.

**Idempotência:** `unique (organization_id, rule_id, source_lead_id)`. A segunda entrega do mesmo evento (retry do `event_log`) bate em `23505` e vira sucesso `already_done`. **Decisão do dono (Q-11a):** se o contato já tem card aberto em B, **cria outro mesmo assim** — cada negócio é independente; não existe opção `skip`/`link`. O novo card nasce ligado ao de origem por `crm_lead_handoffs`. Dono do novo card (Q-11b): `none` (padrão), `keep` ou `fixed`.

**Anti-laço, em duas camadas:**
1. **Ao salvar:** o grafo de regras de handoff (origem → destino, por funil) é checado; ciclo (`A→B→A`, `A→B→C→A`) é recusado com 422 `handoff_cycle`.
2. **Em execução (decisão do dono, Q-10):** a cadeia A→B→C é **permitida**; cada salto é uma regra própria disparada por um ganho novo (de pessoa ou da IA no card de B). A guarda é: (a) ciclo recusado ao salvar; (b) idempotência por (regra, card de origem) em `crm_lead_handoffs`; (c) um evento de ganho dispara no máximo uma vez cada regra; (d) defesa extra: a ação recusa quando a cadeia já tem 5 saltos. O disjuntor de rajada do PR0 é por negócio e não impede a cadeia.

**Autorização:** a ação roda como ator de sistema (`webhook_source`) e cruza unidades de propósito (D10). Quem **configura** a regra precisa ser `manager` com alcance de A **e** de B, ou `admin`; senão um gerente da Conesul injetaria cards na Montanes. O card em B nasce visível pelas regras de B (funil, acesso), não pelas de A.

## 7. Telas (cada uma com porta em `lib/navigation/registry.ts`)
Rotas abaixo são **propostas**; o PR de cada tela confere a rota real das telas existentes (NÃO VERIFICADO aqui).

| Tela | Rota proposta | Quem | Faz |
|---|---|---|---|
| **Unidades** (nova) | `/app/settings/tenant/units` | `admin` | Cria, renomeia e apaga unidade; lista os departamentos de cada uma; liga departamento→unidade. |
| **Departamentos** (existe, #67) | tela atual de departamentos | `admin` | Ganha o campo "Unidade". |
| **Funis** (existe) | `/app/settings/tenant/pipelines` | `admin` edita / `manager` vê | Ganha "Departamento do funil" e o bloco **"Quem acessa este funil"** (seletor múltiplo de atendentes; destaca quem é do departamento e ainda não tem acesso). |
| **Equipe** (existe) | tela atual de equipe | `admin` | Para `manager`: "Unidades que gerencia". Para `agent`: "Funis liberados" (a mesma relação vista pelo outro lado). |
| **Canais** (existe) | tela atual de canais | `admin` | Por número: "Departamento", "Funil de entrada" e "Etapa de entrada" (o seletor só mostra funis do departamento escolhido). |
| **Agente de IA › publicar** (existe) | tela atual do agente | `manager`+ | Aviso se o funil de entrada do número do agente não está em `pipeline_ids`. |
| **Automação › Regras** (existe) | tela atual de automações | `manager`+ | Gatilhos novos e ação "Passar para outro funil" (assistente em 3 passos: funil/etapa de destino, dono, se já houver card aberto). Mostra o grafo A→B e recusa ciclo. |
| **Acesso por unidade (assistente)** (nova) | `/app/settings/tenant/unit-access` | `admin` | Pré-visualização antes de ligar (quantas pessoas deixariam de ver quantos funis/cards/contatos, calculado com a regra nova em modo leitura, sem ligar); atalho **explícito** "liberar todos os funis atuais aos atendentes atuais"; liga e desliga com confirmação. |

Textos em `pt-BR`, `en` e `es` (dicionário em `lib/i18n`). Portas conferidas por `tests/unit/navegacao-completude.test.ts`.

## 8. Laços de retorno (Sistema Vivo, invariante 7)
| Quando | O que acontece | Artefato |
|---|---|---|
| A regra A→B falha (B arquivado, etapa apagada, dono sem acesso, erro) | A execução grava `failed` com motivo na aba Atividade da regra; o card de A **permanece ganho**; abre item `handoff_failed` na Central dos gerentes dos dois funis; reprocessável pela tela. | execuções do motor + Central |
| Falha no meio (card criado, vínculo não) | Impossível: `fn_handoff_lead` é uma transação. | RPC |
| Funil de entrada arquivado ou apagado | Recusado com 409 `pipeline_is_entry_of_channel` enquanto algum número o referenciar. Se ocorrer por caminho que escape, o lead nasce no `is_default` e a Central recebe `entry_funnel_invalid`. A conversa nunca fica sem lead por isso. | `channel_sessions`, Central |
| Departamento do número apagado | 409 `department_not_empty` (NO ACTION, 0239). | FK |
| Atendente perde acesso a funil com cards dele | Os cards **não mudam de dono**; o atendente deixa de vê-los; a Central do gerente recebe `access_removed_with_cards` com a contagem e link para reatribuir. Os cards seguem nas métricas do gerente. | `user_pipeline_access`, Central |
| Funil muda de departamento | Gerentes da unidade antiga perdem de vista; aviso `pipeline_moved_department` aos dois lados; cards acompanham. Recusado se algum número tem esse funil como entrada (a FK composta o impede). | FK composta |
| Gerente perde a unidade | Perde de vista; cards em nome dele ficam; aviso à Central do admin. | `manager_units` |
| Ligar o interruptor deixaria atendente sem nada | Evitado pela pré-visualização; desligar restaura o comportamento de hoje na hora. | assistente |
| Contato com card só em unidade que o atendente não alcança | Some da lista dele; a busca por CPF informa "já existe" e a tela sugere "peça ao gerente da unidade". | §4.1 |

## 9. Rastreabilidade
| Requisito | Onde |
|---|---|
| RF-1, RF-2 | §3.1 |
| RF-3, RF-4, RF-5, RF-6 | §3.1, §3.2, §3.3, §4 |
| RF-7, RF-8 | §3.2, §4.1 |
| RF-9, RF-10, RF-11 | §3.1, §3.5 |
| RF-12, RF-13 | §6 |
| RF-14, RF-15 | §3.4 |
| RF-16 | §7 |
| RF-17 | §8 |
| RNF-1 a RNF-3 | §2, §3.2, `04-tarefas.md` |

## 10. Living System Checklist
- **Entrada e saída:** entrada = admin configura (§7) e eventos `lead.won/lost/assigned`; saída = cards em B, avisos na Central, linhas em `crm_lead_handoffs`.
- **Emite atividade/log:** `handoff_created` na timeline dos dois cards (`crm_lead_activities`); toda mutação de unidade, acesso e interruptor em `api_audit_log`; execução do motor no registro de execuções das regras.
- **Aparece na tela:** timeline do card, aba Atividade da regra, Central, assistente de acesso, bloco "Quem acessa" no funil.
- **Porta na navegação:** Unidades e Assistente de acesso novos em `registry.ts`; as demais telas já existem.
- **Anti-morte:** falha do handoff e funil de entrada inválido abrem item na Central; o card de A nunca fica sem destino conhecido (vínculo ou aviso).
- **Laço de retorno:** §8, linha por linha.
- **Mapa vivo (`docs/architecture/`):** novo `unidades-e-acesso.architecture.json` com `organization_units`, `manager_units`, `user_pipeline_access`, `crm_lead_handoffs`, as funções de §3.2 e arestas para `crm_pipelines`, `departments`, `channel_sessions`, `contacts`, motor de automação e Central (≥2 arestas por peça); `docs/architecture/README.md` atualizado.

## 11. Riscos
| Risco | Mitigação |
|---|---|
| Desempenho: `fn_can_view_contact` faz `EXISTS` em `crm_leads` e `conversations` por contato lido | Índices de §3.1; `offset 0`; `EXPLAIN` no volume real (RNF-2); gate de medição antes do PR que liga. Se reprovar, coluna derivada mantida por trigger (decisão futura, não agora). |
| Vazamento por rota com client admin que ignora a RLS | PR de API/MCP **antes** do PR que liga a regra no banco (mesma ordem da #67: T3 antes da T4b), com inventário de rotas por varredura de AST como em `67-t3-5`. |
| `23505` de CPF confirma a existência e ainda traz dado | Tradução única para `409 contact_exists_out_of_scope` (§4.1) e teste de contrato. |
| Atendente "some" ao ligar | Pré-visualização, atalho explícito e interruptor reversível. |
| Duas regras A→B diferentes no mesmo evento | A unicidade é por regra; duas regras criam dois cards. Declarado: é o que o dono configurou. |
| Mudar `department_id` do funil mexe na visibilidade de milhares de cards | Só `admin`, com pré-visualização de contagem; efeito derivado (sem reescrever linhas). |
| Realtime publica linha para quem não a vê | Inventário do Realtime no PR4 (como a #137 fez para notas); publicar tabela só com RLS aplicável. |
