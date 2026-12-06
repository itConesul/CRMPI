/**
 * Toda ferramenta do MCP declara o que o alcance por departamento do token exige dela (#67, T3.6, T6, CA-10).
 *
 * A fonte é `docs/specs/sdd/67-t3-6-mcp-com-departamento/06-inventario-t0.md`. Ferramenta nova que não entre numa das
 * listas reprova aqui: quem a cria tem de dizer se ela alcança conversa (R-2 da spec).
 *
 * ⚠️ Este teste prova a CLASSIFICAÇÃO, não o filtro. Que cada ferramenta das cinco primeiras listas filtra de fato é
 * provado pelos testes de alcance de cada uma e pela spec e2e.
 */
import { describe, expect, it } from "vitest";

import { allTools } from "@/lib/mcp/tools";

/** Alcançam conversa: precisam de filtro na consulta ou de guarda antes do efeito. */
const COM_ALCANCE = {
  conversa_por_id_ou_lista: [
    "crm_list_conversations",
    "crm_get_conversation",
    "crm_get_conversation_history",
    "crm_send_whatsapp_message",
    "crm_request_human_handoff",
    "crm_assign_conversation",
    "crm_resume_ai_attendance",
    "crm_manage_tags",
  ],
  linha_ligada_a_conversa: [
    "crm_list_human_cases",
    "crm_get_human_case",
    "crm_add_case_note",
    "crm_close_human_case",
    "crm_list_appointments",
    "crm_reschedule_appointment",
    "crm_cancel_appointment",
    "crm_confirm_appointment",
    "crm_set_appointment_outcome",
    "crm_list_followups",
    "crm_cancel_followup",
  ],
  /** Escolhe a conversa pelo contato, e escolher já grava: a guarda vem antes (04-tarefas, T4). */
  escolhe_a_conversa: ["crm_schedule_followup"],
  agregado_de_conversas: ["crm_get_queue_status", "crm_list_tags", "crm_list_at_risk_leads"],
} as const;

/** Não precisam de filtro de departamento, e o motivo é o nome da lista. */
const SEM_ALCANCE = {
  /** Para token externo o compromisso nasce sem conversa (Q-5; 04-tarefas, T4). */
  nasce_sem_conversa: ["crm_book_appointment"],
  /** O handler anexa a prévia da conversa, mas a ferramenta monta a resposta sem ela (`contacts.alcance.test.ts`). */
  nao_devolve_a_previa: ["crm_search_contacts", "crm_get_contact"],
  /** Texto da organização, não de um setor (Q-6 e Q-7, decisão do dono). */
  texto_da_organizacao: [
    "crm_search_knowledge",
    "crm_list_improvement_proposals",
    "crm_get_org_memory",
    "crm_save_org_memory",
  ],
  nao_le_conversa: [
    "crm_list_event_types",
    "crm_find_free_slots",
    "crm_list_contact_orders",
    "crm_search_products",
    "crm_list_knowledge_sources",
    "crm_list_pipelines",
    "crm_list_stages",
    "crm_create_stage",
    "crm_update_stage",
    "crm_archive_stage",
    "crm_list_message_templates",
    "crm_render_message_template",
    "crm_propose_contact_field",
  ],
  /** Negócio segue a dimensão do lead, que não tem setor. */
  dimensao_lead: [
    "crm_list_leads",
    "crm_get_lead",
    "crm_create_lead",
    "crm_update_lead",
    "crm_move_lead_stage",
    "crm_close_demand",
    "crm_propose_reactivation",
  ],
  operacao_sem_conteudo_de_conversa: [
    "crm_list_webhook_sources",
    "crm_list_webhook_source_events",
    "crm_create_webhook_source",
    "crm_set_webhook_source_active",
    "crm_list_automation_rules",
    "crm_list_automation_runs",
    "crm_set_automation_rule_active",
    "crm_list_privacy_requests",
  ],
  /** A carga da equipe precisa contar todos os setores. */
  agregado_de_equipe: ["crm_list_available_attendants", "crm_list_team_members"],
} as const;

const classificadas: string[] = [...Object.values(COM_ALCANCE), ...Object.values(SEM_ALCANCE)].flatMap((l) => [...l]);
const doCatalogo = allTools.map((t) => t.name);

describe("classificação das ferramentas do MCP por alcance de departamento (CA-10)", () => {
  it("toda ferramenta do catálogo está em uma lista", () => {
    expect(doCatalogo.filter((nome) => !classificadas.includes(nome))).toEqual([]);
  });

  it("nenhuma lista cita ferramenta que não existe", () => {
    expect(classificadas.filter((nome) => !doCatalogo.includes(nome))).toEqual([]);
  });

  it("nenhuma ferramenta está em duas listas", () => {
    expect(classificadas.filter((nome, i) => classificadas.indexOf(nome) !== i)).toEqual([]);
  });
});
