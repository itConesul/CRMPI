/**
 * POST /api/v1/conversations/[id]/scheduled-messages — agenda um texto para um instante futuro (#71, spec B, RF-11).
 * GET  /api/v1/conversations/[id]/scheduled-messages — as pendentes desta conversa (RF-13).
 *
 * Escrita só pelo servidor: a conversa é conferida com o cliente de SESSÃO (a RLS decide se quem chama a vê) e a
 * linha é gravada com o cliente admin, filtrando a organização do cookie — o papel autenticado não tem INSERT na
 * tabela. Quem dispara é o cron `scheduled-messages`.
 */
import { type NextRequest } from "next/server";

import { requestIdDe } from "@/lib/api/request-id";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { knobsDoCanal } from "@/lib/automation/janela-do-canal";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { avaliarAgendamento } from "@/lib/mensagens-agendadas/avaliar";
import { mensagemAgendadaSchema } from "@/lib/schemas/mensagem-agendada";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const COLUNAS_PUBLICAS = "id, conversation_id, author_user_id, body, scheduled_for, status, created_at";

export async function POST(req: NextRequest, { params }: RouteParams): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);
  const authz = await requireRole("agent", { requestId, resource: "conversations" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { user, org } = authz;
  const { id } = await params;

  const raw = await req.json().catch(() => null);
  const parsed = mensagemAgendadaSchema.safeParse(raw);
  if (!parsed.success) {
    return fail("validation_failed", t("Dados inválidos."), 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });
  }

  // A RLS decide se esta pessoa vê a conversa: sem linha, 404 (não revela se existe).
  const supabase = await createClient();
  const { data: conversa, error: erroConversa } = await supabase
    .from("conversations")
    .select(
      "id, last_inbound_at, channel_session_id, contacts:contact_id(is_anonymized), channel_sessions:channel_session_id(provider)",
    )
    .eq("id", id)
    .eq("organization_id", org.orgId)
    .maybeSingle();
  if (erroConversa) return fail("internal_error", erroConversa.message, 500, { requestId });
  if (!conversa) return fail("not_found", t("Conversa não encontrada."), 404, { requestId });

  const c = conversa as unknown as {
    id: string;
    last_inbound_at: string | null;
    channel_session_id: string | null;
    contacts: { is_anonymized: boolean | null } | null;
    channel_sessions: { provider: string | null } | null;
  };

  // O gatilho de anonimização age UMA vez: agendar para contato já anonimizado deixaria o texto para sempre.
  if (c.contacts?.is_anonymized) {
    return fail("unprocessable_entity", t("Este contato foi anonimizado: não é possível agendar mensagem."), 422, { requestId });
  }

  const admin = createAdminClient();
  const agora = new Date();
  const knobs = await knobsDoCanal(admin, org.orgId, c.channel_session_id ?? "");

  const veredito = avaliarAgendamento({
    corpo: parsed.data.body,
    agendadaPara: parsed.data.scheduled_for,
    agora,
    provider: c.channel_sessions?.provider ?? null,
    ultimaEntradaEm: c.last_inbound_at,
    knobs,
  });

  if (!veredito.ok) {
    switch (veredito.codigo) {
      case "validation_failed":
        return fail("validation_failed", t("Dados inválidos."), 422, {
          requestId,
          details: { motivo: veredito.motivo, ...(veredito.variaveis ? { variaveis: veredito.variaveis } : {}) },
        });
      case "scheduled_for_invalid":
        return fail("scheduled_for_invalid", t("Escolha uma data e hora no futuro."), 422, { requestId });
      case "outside_send_window":
        return fail("outside_send_window", t("Esse horário está fora da janela de envio do número."), 422, {
          requestId,
          details: { next_opening: veredito.proximaAbertura },
        });
      case "outside_messaging_window":
        return fail("outside_messaging_window", t("A janela de 24h estará fechada nesse horário: só um modelo aprovado sai daqui."), 422, {
          requestId,
        });
    }
  }

  const { data: criada, error } = await admin
    .from("scheduled_messages")
    .insert({
      organization_id: org.orgId,
      conversation_id: c.id,
      author_user_id: user.id,
      body: veredito.corpo,
      scheduled_for: veredito.instante.toISOString(),
    })
    .select(COLUNAS_PUBLICAS)
    .single();
  if (error || !criada) return fail("internal_error", error?.message ?? "Falha ao agendar.", 500, { requestId });

  void audit({
    action: "scheduled_message.created",
    actorUserId: user.id,
    organizationId: org.orgId,
    resourceType: "scheduled_message",
    resourceId: criada.id,
    requestId,
    // Sem o texto: o log de auditoria é append-only e não pode guardar o que a anonimização precisa apagar.
    metadata: { conversation_id: c.id, scheduled_for: criada.scheduled_for },
  });
  return ok(criada, { status: 201, requestId });
}

export async function GET(req: NextRequest, { params }: RouteParams): Promise<Response> {
  const requestId = requestIdDe(req);
  const authz = await requireRole("agent", { requestId, resource: "conversations" });
  if (!authz.ok) return authz.response;
  const { org } = authz;
  const { id } = await params;

  // Cliente de sessão: a policy de `scheduled_messages` só devolve linha de conversa que esta pessoa vê.
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("scheduled_messages")
    .select(COLUNAS_PUBLICAS)
    .eq("organization_id", org.orgId)
    .eq("conversation_id", id)
    .eq("status", "pending")
    .order("scheduled_for", { ascending: true });
  if (error) return fail("internal_error", error.message, 500, { requestId });
  return ok(data ?? [], { requestId });
}
