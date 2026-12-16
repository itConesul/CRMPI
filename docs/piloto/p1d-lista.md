# P1d — lista ANTES de corrigir (2026-12-16)

Gerada do `supabase/baseline.sql` aplicado num Postgres efêmero (`pg_policies`), mais a varredura de AST. **Nada foi corrigido.** O classificador é **grosseiro**: chama de "só organização" a policy cujo texto não consulta papel, visibilidade, vínculo nem o próprio usuário. Cada linha é candidata e vira caso de teste ANTES de virar correção. Policy permissiva é OR: vale a mais aberta de cada comando, e uma `FOR ALL` só de organização anula a policy de visibilidade que existir ao lado.

Vínculo: **L**=lead_id, **C**=contact_id, **V**=conversation_id, **P**=pipeline_id.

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
