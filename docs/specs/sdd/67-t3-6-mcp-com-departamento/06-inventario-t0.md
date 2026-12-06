# 06 — Inventário das ferramentas (T0)

**Medido em 2026-12-04, por leitura de código** (rastreio das chamadas `from`/`rpc`/SQL por AST, depois leitura dos pontos
que devolvem dado). Nada foi executado contra banco. O rastreio não segue método de classe nem tabela montada em variável.

São 60 ferramentas: **26 precisam de filtro ou guarda; 34 não** (30 pela leitura, 4 por decisão do dono, Q-6 e Q-7). Onde este arquivo diverge do `02-design.md` §2.4, vale este.

## Precisam de ação

| Grupo | Ferramentas | O que a T3/T4 faz |
|---|---|---|
| A. Conversa pelo id ou em lista (8) | `crm_list_conversations`, `crm_get_conversation`, `crm_get_conversation_history`, `crm_send_whatsapp_message`, `crm_request_human_handoff`, `crm_assign_conversation`, `crm_resume_ai_attendance`, `crm_manage_tags` (só alvo `conversation`) | filtro na consulta ou guarda antes de qualquer efeito |
| B. Linha ligada a uma conversa (11) | `crm_list_human_cases` (lista **e** contagem), `crm_get_human_case`, `crm_add_case_note`, `crm_close_human_case`, `crm_list_appointments`, `crm_reschedule_appointment`, `crm_cancel_appointment`, `crm_confirm_appointment`, `crm_set_appointment_outcome`, `crm_list_followups`, `crm_cancel_followup` | guarda pela conversa da linha; sem conversa vale a Q-5. As duas de escrita de caso usam SQL direto (`pg`), fora do client do contexto |
| C. A ferramenta **escolhe** a conversa pelo contato (2) | `crm_schedule_followup`, `crm_book_appointment` | conferir a conversa escolhida pela fronteira de atendimento antes de gravar. Em `crm_book_appointment` **não foi medido** qual conversa fica vinculada |
| D. Agregado ou derivado de conversas (3) | `crm_get_queue_status`, `crm_list_tags`, `crm_list_at_risk_leads` | contar e listar só o alcance |
| E. Contato com resumo de conversa (2) | `crm_search_contacts`, `crm_get_contact` | os dois devolvem prévia da última mensagem (`withConversas`): escolher a última conversa **visível** |

**Correção ao grupo E (2026-12-04, #238):** `crm_search_contacts` e `crm_get_contact` **não** devolvem a prévia. O
handler compartilhado a anexa, mas as duas ferramentas montam a resposta sem ela
(`lib/mcp/tools/contacts.alcance.test.ts`). Não precisam de filtro, e as contagens abaixo passam a ser 24 com ação e 36
sem. `crm_book_appointment` também não precisa (#229), o que deixa **23 com ação e 37 sem**.

## Texto da organização, sem filtro (4)

| Ferramenta | O que foi lido |
|---|---|
| `crm_search_knowledge` | o acervo tem a fonte "Conversas anteriores": atendimentos resolvidos, marcados por alguém e anonimizados (`lib/ai/rag/ingest/conversations.ts`). Não guarda setor |
| `crm_list_improvement_proposals` | texto gerado por modelo a partir de turnos de conversa; `evidence` leva ids, não trechos |
| `crm_get_org_memory`, `crm_save_org_memory` | texto livre da organização. Um token restrito pode gravar o que todos leem |

## Nada a fazer (30)

- **Sem conversa:** `crm_list_event_types`, `crm_find_free_slots` (só intervalos), `crm_list_contact_orders`,
  `crm_search_products`, `crm_list_knowledge_sources`, `crm_list_pipelines`, `crm_list_stages`, `crm_create_stage`,
  `crm_update_stage`, `crm_archive_stage`, `crm_list_message_templates`, `crm_render_message_template`,
  `crm_propose_contact_field`.
- **Dimensão `lead` (sem setor):** `crm_list_leads`, `crm_get_lead`, `crm_create_lead`, `crm_update_lead`,
  `crm_move_lead_stage`, `crm_close_demand` (apesar do nome, fecha o **negócio**), `crm_propose_reactivation`.
- **Operação, sem conteúdo de conversa na resposta:** `crm_list_webhook_sources`, `crm_list_webhook_source_events` (só
  nomes de campos), `crm_create_webhook_source`, `crm_set_webhook_source_active`, `crm_list_automation_rules`,
  `crm_list_automation_runs` (nome da regra, estado e texto de erro; o conteúdo possível do erro **não foi medido**),
  `crm_set_automation_rule_active`, `crm_list_privacy_requests`.
- **Agregado de equipe:** `crm_list_available_attendants`, `crm_list_team_members`.

## Diferenças em relação ao §2.4
1. `crm_list_tags` estava como "sem conversa", mas conta as etiquetas das conversas: entra no grupo D.
2. `crm_close_demand` estava como guarda por conversa, mas fecha um negócio: sai.
3. `crm_list_leads` e `crm_get_lead` não devolvem resumo de conversa nem atividade: não há o que esconder.
4. As "não medidas" de operação e privacidade não carregam conteúdo de conversa; memória, propostas e conhecimento viram
   as perguntas Q-6 e Q-7.

## Perguntas ao dono (respondidas)

Respondidas em 2026-12-04: o dono (Sciuba) aceitou as duas recomendações.

| # | Pergunta | Decisão (recomendação aceita) |
|---|---|---|
| Q-6 | O token restrito busca no acervo "Conversas anteriores", que vem de qualquer setor? | **Sim.** É conhecimento da empresa: alguém marcou e o texto é anonimizado |
| Q-7 | Memória da organização e propostas de melhoria ficam visíveis (e a memória, gravável) para token restrito? | **Sim.** São da organização, não de um setor |

## Quem monta o `McpContext` (T2)
`lib/mcp/server.ts`, `lib/ai/runtime/agent.ts` e `lib/agent-engine/edge/crm/mcp-tools.ts`.
