# P1d — lista (corrigida em 2026-12-16)

## ⚠️ CORREÇÃO DA PRIMEIRA VERSÃO DESTA LISTA

A primeira versão contou **policies**, e isso superestimou o problema por dois motivos que a medição não considerava. Quem leu
"184 pares em 61 tabelas" leu um número errado; o certo está abaixo.

1. **Policies `conversa_visivel_*` são RESTRITIVAS** (`AS RESTRICTIVE`). Elas se somam por E à policy de organização, e não por OU.
   As "7 em que a policy de organização anula a de visibilidade" (`lead_notes`, `lead_state`, `lead_checkpoints`,
   `crm_lead_reactivations`, `contact_field_proposals`, `followup_enrollments`, `agent_cases`), mais `demandas`, `calendar_appointments`
   (leitura) e `ai_agent_runs`, **não vazam por esse caminho**: a restritiva vale. Ficaram de fora do P1d-1 por isso.
2. **Policy sem `GRANT` não expõe nada.** O acesso efetivo é *privilégio de tabela E policy*. `job_queue`, `lead_state_transitions`,
   `ai_invocations` e `ai_router_decisions` não têm nenhum `GRANT` a `authenticated` (e a maioria das tabelas de configuração só tem
   `SELECT`), então a policy de organização delas não é alcançável pela sessão. Só 22 tabelas têm escrita aberta de fato a quem tem a
   sessão, e várias dessas são falso positivo do classificador (`organizations`, `incidents`: só admin de plataforma).

**Decisão do dono (2026-12-16):** `llm_calls` e `ai_agent_runs` são lidas **só pelo admin** com o interruptor ligado. O gerente não lê: `llm_calls` guarda trecho de conversa (prompt e resposta) sem filtro de unidade, e a leitura do gerente vazaria conversa de outra unidade. A IA está fora da Fase 1; leitura do gerente filtrada pela visibilidade da conversa fica para quando a IA entrar. Desligado: como hoje (todo membro lê `llm_calls`; `ai_agent_runs` segue a restritiva por conversa).

O que o P1d-1 fecha (migration 0278, `tests/invariants/p1d1-operacionais-e-filhas-por-alcance.test.ts`), todos com vazamento
provado antes da correção: `send_ledger`, `llm_calls`, `ai_agent_runs`, `before_send_traces`, `cron_jobs`, `crm_lead_scores`,
`crm_lead_risk_states`, `crm_lead_activities` (INSERT: leitor escrevia), `crm_lead_links` (INSERT/UPDATE/DELETE).

Descoberta lateral: o gatilho `fn_validate_activity_lead_org` já recusava (`lead_not_found`) atividade de negócio que a pessoa não
enxerga, porque lê `crm_leads` pela RLS. A policy nova faz o mesmo na borda e acrescenta o piso de papel (`agent`).

Pendente para o P1d-2 (escrita aberta com GRANT, medida acima): `agent_case_events` (INSERT), `orders` (INSERT), `api_audit_log`
(INSERT por membro) e as tabelas de configuração com escrita pela sessão (`channel_session_warmup`, `followup_*`, `knowledge_searches`,
`meta_templates`, `nuvemshop_products`, `org_memory_*`, `skill_activations`, `storage_redaction_queue`, `idempotency_keys`), cada uma
com o caminho de código de quem escreve. E o piso de papel `agent` na escrita das tabelas já restringidas por visibilidade: a verificar
com teste antes de afirmar (a hipótese: o leitor que vê a conversa escreveria nelas direto no banco; a rota recusa, o banco talvez não).

---


Gerada do `supabase/baseline.sql` aplicado num Postgres efêmero (`pg_policies`), mais a varredura de AST. **Nada foi corrigido.** O classificador é **grosseiro**: chama de "só organização" a policy cujo texto não consulta papel, visibilidade, vínculo nem o próprio usuário. Cada linha é candidata e vira caso de teste ANTES de virar correção. Policy permissiva é OR: vale a mais aberta de cada comando, e uma `FOR ALL` só de organização anula a policy de visibilidade que existir ao lado.

Vínculo: **L**=lead_id, **C**=contact_id, **V**=conversation_id, **P**=pipeline_id.

> **As seções (a) a (e) abaixo são a primeira versão, preservadas como registro. Os números e a lista de "anuladas" delas estão superados pela correção acima.**

## (a) Tabelas operacionais — só admin com o interruptor ligado

| Tabela | Vínculo | Policy só de organização (leitura e escrita) | Outras policies |
|---|---|---|---|
| `ai_agent_runs` | CV | `tenant_isolation_ai_agent_runs_all` | `conversa_visivel_ai_agent_runs_delete`, `conversa_visivel_ai_agent_runs_insert`, `conversa_visivel_ai_agent_runs_select`, `conversa_visivel_ai_agent_ |
| `before_send_traces` | C | `tenant_isolation_before_send_traces_all` | — |
| `llm_calls` | C | `tenant_isolation_llm_calls_all` | — |
| `send_ledger` | C | `tenant_isolation_send_ledger_all` | — |
| `job_queue` | C | `tenant_isolation_job_queue_all` | — |
| `cron_jobs` | C | `tenant_isolation_cron_jobs_all` | `cron_jobs_insert_agent`, `support_write_delete`, `support_write_insert`, `support_write_update` |

Regra proposta: desligado, igual a hoje; ligado, leitura e escrita só `admin` (o `service_role` não passa por policy). `ai_agent_runs` tem policy de visibilidade por conversa (0254), mas a `FOR ALL` de organização ao lado a anula.

## (b) As 12 tabelas de atendimento — herdam do negócio/contato/conversa

| Tabela | Vínculo | Herda de (reaproveitando as `fn_*_ctx`) | Policy só de organização | Visibilidade que já existe |
|---|---|---|---|---|
| `lead_notes` | C | contato | `tenant_isolation_lead_notes_all` | 4 policies `conversa_visivel_*` |
| `lead_state` | C | contato | `tenant_isolation_lead_state_all` | 4 policies `conversa_visivel_*` |
| `lead_state_transitions` | C | contato | `tenant_isolation_lead_state_transitions_all` | — |
| `lead_checkpoints` | CV | contato e conversa | `tenant_isolation_lead_checkpoints_all` | 3 policies `conversa_visivel_*` |
| `crm_lead_scores` | L | negócio | `tenant_isolation_crm_lead_scores_all` | — |
| `crm_lead_risk_states` | L | negócio | `tenant_isolation_crm_lead_risk_states_all` | — |
| `crm_lead_reactivations` | L | negócio | `tenant_isolation_crm_lead_reactivations_all` | 4 policies `conversa_visivel_*` |
| `calendar_appointments` | CV | contato e conversa | `calendar_appointments_select` | 4 policies `conversa_visivel_*` |
| `contact_field_proposals` | CV | contato e conversa | `tenant_isolation_contact_field_proposals_all` | 4 policies `conversa_visivel_*` |
| `demandas` | LC | negócio, contato e conversa | `conversa_visivel_demandas_select`, `tenant_isolation_demandas_all` | — |
| `followup_enrollments` | CV | contato e conversa | `tenant_isolation_followup_enrollments_all` | 4 policies `conversa_visivel_*` |
| `agent_cases` | LV | negócio e conversa | `tenant_isolation_agent_cases_all` | 4 policies `conversa_visivel_*` |

## (c) Varredura de escrita: INSERT/UPDATE/DELETE que só exigem ser membro

**184 pares (policy, comando) em 61 tabelas** (a contagem anterior, 64, usava um filtro que descartava qualquer texto com "role").

### Com vínculo a negócio, contato ou conversa

| Tabela | Vínculo | Comandos abertos a qualquer membro | Policy |
|---|---|---|---|
| `agent_cases` | LV | DELETE, INSERT, UPDATE | `tenant_isolation_agent_cases_all` |
| `agent_inbox_items` | V | DELETE, INSERT, UPDATE | `tenant_isolation_agent_inbox_items_all` |
| `ai_agent_runs` | CV | DELETE, INSERT, UPDATE | `tenant_isolation_ai_agent_runs_all` |
| `ai_invocations` | V | DELETE, INSERT, UPDATE | `tenant_isolation_ai_invocations_all` |
| `ai_router_decisions` | V | DELETE, INSERT, UPDATE | `tenant_isolation_ai_router_decisions_all` |
| `before_send_traces` | C | DELETE, INSERT, UPDATE | `tenant_isolation_before_send_traces_all` |
| `contact_field_proposals` | CV | DELETE, INSERT, UPDATE | `tenant_isolation_contact_field_proposals_all` |
| `crm_lead_activities` | LCV | INSERT | `crm_lead_activities_insert` |
| `crm_lead_links` | L | DELETE, INSERT, UPDATE | `crm_lead_links_delete`, `crm_lead_links_insert`, `crm_lead_links_update` |
| `crm_lead_reactivations` | L | DELETE, INSERT, UPDATE | `tenant_isolation_crm_lead_reactivations_all` |
| `crm_lead_risk_states` | L | DELETE, INSERT, UPDATE | `tenant_isolation_crm_lead_risk_states_all` |
| `crm_lead_scores` | L | DELETE, INSERT, UPDATE | `tenant_isolation_crm_lead_scores_all` |
| `cron_jobs` | C | DELETE, INSERT, UPDATE | `tenant_isolation_cron_jobs_all` |
| `demanda_conversas` | V | DELETE, INSERT, UPDATE | `tenant_isolation_demanda_conversas_all` |
| `demandas` | LC | DELETE, INSERT, UPDATE | `conversa_visivel_demandas_delete`, `conversa_visivel_demandas_insert`, `conversa_visivel_demandas_update`, `tenant_isolation_demandas_all` |
| `followup_enrollments` | CV | DELETE, INSERT, UPDATE | `tenant_isolation_followup_enrollments_all` |
| `job_queue` | C | DELETE, INSERT, UPDATE | `tenant_isolation_job_queue_all` |
| `lead_checkpoints` | CV | DELETE, INSERT, UPDATE | `tenant_isolation_lead_checkpoints_all` |
| `lead_notes` | C | DELETE, INSERT, UPDATE | `tenant_isolation_lead_notes_all` |
| `lead_state` | C | DELETE, INSERT, UPDATE | `tenant_isolation_lead_state_all` |
| `lead_state_transitions` | C | DELETE, INSERT, UPDATE | `tenant_isolation_lead_state_transitions_all` |
| `llm_calls` | C | DELETE, INSERT, UPDATE | `tenant_isolation_llm_calls_all` |
| `orders` | C | INSERT | `orders_tenant_insert` |
| `send_ledger` | C | DELETE, INSERT, UPDATE | `tenant_isolation_send_ledger_all` |

### Sem vínculo (configuração, fila e telemetria da organização)

`agent_case_events`, `api_audit_log`, `channel_knobs`, `channel_session_health`, `channel_session_warmup`, `disclosure_template_pointers`, `disclosure_template_versions`, `flywheel_distiller_proposals`, `flywheel_judge_verdicts`, `followup_enrollment_events`, `followup_flow_pointers`, `followup_flow_versions`, `idempotency_keys`, `incidents`, `judge_alignment_pool`, `knowledge_searches`, `meta_templates`, `metrics`, `nuvemshop_products`, `org_memory_entries`, `org_memory_pointers`, `org_memory_versions`, `organizations`, `outbound_copies`, `pacing_ledger`, `playbook_pointers`, `playbook_versions`, `promise_table_pointers`, `promise_table_versions`, `reentry_knob_pointers`, `reentry_knob_versions`, `reentry_template_pointers`, `reentry_template_versions`, `skill_activations`, `skill_pointers`, `skill_versions`, `storage_redaction_queue`

Cada uma precisa de decisão de papel mínimo. Muitas só são escritas pelo servidor com `service_role`, e a policy de membro é superfície morta: nesse caso o conserto é **tirar** a escrita da sessão. `crm_lead_activities` abre a lista, como você definiu: hoje o INSERT só exige ser membro da organização (`with_check` sem papel nem visibilidade do negócio).

## (d) Pontos da varredura de AST (card, funil e etapa)

Hoje **55** pontos (eram 61 em 2026-12-07), acrescentando `crm_leads`, `crm_pipelines`, `crm_stages` e `crm_lead_links` a `TABELAS_PROTEGIDAS` (`tests/unit/visibilidade-varredura.analisador.ts`) e rodando `pnpm exec vitest run tests/unit/visibilidade-varredura.test.ts`. Por grupo: funis e etapas por rota (sessão, a RLS já vale); `montarQuadro` e `followup-flows/publish` (admin); runtime do agente (`stage-operations`, `agent-stage-sync`, `handoff-stage-move`, `appointment-stage-move`, `encerramento`, `criar-negocio`, `participantes`: `sistema` com motivo); automação e operação (`automation/*`, `operacao/*`, `instalacao/retrato`: `sistema`); relatórios e conversões (`conversoes/*`, `leads/agent-activity`: filtrar pelo ator); MCP (`mcp/tools/leads`, `retencao`: P1c); push e inbox (`notifications/push.handler`, `inbox/atividade-de-comando`).

## (e) Divergências da matriz ainda abertas

D-2 (`fn_activity_report`), D-3 (contato do participante do negócio), D-4 (número → funil de entrada) e D-7 (avisos): `docs/piloto/hierarquia-e-acesso.md`.

## (f) Fechamento no P1d-3 (migration 0280, 2026-12-17)

- `idempotency_keys` só do servidor (`tests/invariants/p1d3-idempotency-so-servidor.test.ts`).
- D-3 contato do participante (`p1d3-contato-do-participante.test.ts`); D-7 avisos sem origem só do admin (`p1d3-avisos-sem-origem.test.ts`);
  D-2 relatório de atividade já respeitava o alcance (`p1d3-relatorio-de-atividade-por-alcance.test.ts`).
- Varredura de AST: `crm_leads`, `crm_pipelines`, `crm_stages` e `crm_lead_links` entraram em `TABELAS_PROTEGIDAS` (29 tabelas). Cada arquivo
  acusado foi classificado, com o motivo, em `tests/unit/visibilidade-varredura.excecoes.ts`: 6 como `sistema` (runtime, sem pessoa), 21 como
  dívida `indeterminado` com o veredito escrito (o teto subiu de 25 para 46, registrado ali), e três arquivos já `classificada` ganharam as leituras novas.
  **Ressalva honesta:** os 21 vereditos foram lidos pelo cabeçalho e pelos chamadores, não provados um a um por teste; o que os vigia é a
  varredura (arquivo novo ou leitura nova reprova) e a RLS (client de sessão). MCP `crm_close_demand` e a reativação por `lead_id` ficam como
  exceção consciente da D-5.
- `tabelas_filhas_de_contato`: a prova de catálogo detecta políticas só por organização. A prova com duas unidades cobre a agenda manual: com acesso por unidade ligado, a política usa o responsável do agendamento e o gerente da unidade dele. Fechada na migration 0284 (2026-12-20): a agenda do Google também segue o dono e a unidade dele, e a prova com duas unidades cobre listagem, leitura por ID, escrita e exclusão (`tests/invariants/agenda-por-unidade.test.ts`). Saiu da trava; no lugar entrou `conversa_sem_departamento` (D-4), que fechou na migration 0285 (2026-12-21).
- As três pendências saíram de `PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO`. Em 2026-12-20 entrou `conversa_sem_departamento` (D-4), fechada na 0285: a lista está vazia. Ligar segue exigindo isolamento por departamento e estrutura completa (`unit_access_requires_structure`).
