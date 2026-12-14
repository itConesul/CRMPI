import type { SupabaseClient } from "@supabase/supabase-js";

import { audit } from "@/lib/audit";
import { ApiError } from "@/lib/api/types";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";

/**
 * Participantes do negócio (spec negocio-como-centro, RF-2 e RF-9): outras pessoas além da principal, cada uma com um papel
 * opcional. A escrita é SÓ do servidor (`crm_lead_participants` não tem política de escrita para o navegador, e um
 * invariante vigia isso): por isso o `admin` grava, e é ESTE código que autoriza, com o cliente de SESSÃO, antes.
 *
 * Cada vínculo e cada remoção gera 1 audit e 1 evento (CA-11), só com ids: nome, CPF, e-mail e telefone nunca entram.
 */

type SB = SupabaseClient;

export interface ContextoDeParticipante {
  organizationId: string;
  actorUserId: string;
  requestId: string;
  idioma?: Idioma;
}

const erro = (c: ContextoDeParticipante, status: number, code: string, pt: string) =>
  new ApiError(status, code, undefined, c.requestId, traduzir(pt, c.idioma ?? "pt-BR"));

async function negocioVisivel(supabase: SB, c: ContextoDeParticipante, leadId: string) {
  const { data, error } = await supabase
    .from("crm_leads")
    .select("id, contact_id")
    .eq("organization_id", c.organizationId)
    .eq("id", leadId)
    .maybeSingle();
  if (error) throw new Error("conferir_visibilidade_falhou");
  if (!data) throw erro(c, 404, "not_found", "Negócio não encontrado.");
  return data as { id: string; contact_id: string | null };
}

async function emitir(admin: SB, c: ContextoDeParticipante, tipo: string, leadId: string, payload: Record<string, unknown>) {
  await admin
    .rpc("emit_event", {
      p_event_type: tipo,
      p_entity_kind: "crm_lead",
      p_entity_id: leadId,
      p_payload: payload,
      p_metadata: { request_id: c.requestId },
      p_organization_id: c.organizationId,
    })
    .then(({ error }) => {
      if (error) console.error(`[${tipo}] emit_event failed`, error.message);
    });
}

export async function adicionarParticipante(
  supabase: SB,
  admin: SB,
  c: ContextoDeParticipante,
  leadId: string,
  entrada: { contact_id: string; role?: string },
): Promise<{ id: string; lead_id: string; contact_id: string; role: string | null }> {
  const negocio = await negocioVisivel(supabase, c, leadId);

  // A pessoa tem de estar no ALCANCE de quem vincula: a service role não enxerga por RLS.
  const { data: pessoa, error: erroPessoa } = await supabase
    .from("contacts")
    .select("id")
    .eq("organization_id", c.organizationId)
    .eq("id", entrada.contact_id)
    .maybeSingle();
  if (erroPessoa) throw new Error("conferir_visibilidade_falhou");
  if (!pessoa) throw erro(c, 404, "not_found", "Pessoa não encontrada.");

  if (negocio.contact_id === entrada.contact_id) {
    throw erro(c, 422, "validation_error", "A pessoa principal do negócio não pode ser também participante.");
  }

  const { data, error } = await admin
    .from("crm_lead_participants")
    .insert({
      organization_id: c.organizationId,
      lead_id: leadId,
      contact_id: entrada.contact_id,
      role: entrada.role ?? null,
      created_by_user_id: c.actorUserId,
    })
    .select("id, lead_id, contact_id, role")
    .single();

  if (error || !data) {
    // Sem `error.message`: o DETAIL de uma violação traz ids e valores de chave.
    if (error?.code === "23505") throw erro(c, 409, "participant_exists", "Esta pessoa já participa do negócio.");
    throw erro(c, 500, "internal_error", "Falha ao adicionar o participante.");
  }
  const p = data as { id: string; lead_id: string; contact_id: string; role: string | null };

  await audit({
    action: "lead.participant_added",
    actorUserId: c.actorUserId,
    organizationId: c.organizationId,
    resourceType: "crm_lead",
    resourceId: leadId,
    requestId: c.requestId,
    metadata: { participant_id: p.id, contact_id: p.contact_id },
  });
  await emitir(admin, c, "lead.participant_added", leadId, { participant_id: p.id, contact_id: p.contact_id });
  return p;
}

export async function removerParticipante(
  supabase: SB,
  admin: SB,
  c: ContextoDeParticipante,
  leadId: string,
  contactId: string,
): Promise<{ removed: true }> {
  await negocioVisivel(supabase, c, leadId);

  // Lê com a sessão: a política de SELECT esconde o participante de quem não vê o negócio.
  const { data: linha, error: erroLeitura } = await supabase
    .from("crm_lead_participants")
    .select("id")
    .eq("organization_id", c.organizationId)
    .eq("lead_id", leadId)
    .eq("contact_id", contactId)
    .maybeSingle();
  if (erroLeitura) throw new Error("conferir_visibilidade_falhou");
  if (!linha) throw erro(c, 404, "not_found", "Participante não encontrado.");
  const participanteId = (linha as { id: string }).id;

  const { error } = await admin
    .from("crm_lead_participants")
    .delete()
    .eq("organization_id", c.organizationId)
    .eq("id", participanteId);
  if (error) throw erro(c, 500, "internal_error", "Falha ao remover o participante.");

  await audit({
    action: "lead.participant_removed",
    actorUserId: c.actorUserId,
    organizationId: c.organizationId,
    resourceType: "crm_lead",
    resourceId: leadId,
    requestId: c.requestId,
    metadata: { participant_id: participanteId, contact_id: contactId },
  });
  await emitir(admin, c, "lead.participant_removed", leadId, { participant_id: participanteId, contact_id: contactId });
  return { removed: true };
}
