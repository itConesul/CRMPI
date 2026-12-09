/**
 * DELETE /api/v1/conversations/[id]/scheduled-messages/[scheduledId] — cancela uma agendada (#71, spec B, RF-13).
 *
 * Quem pode agendar na conversa pode cancelar as pendentes dela. Só `pending` cancela: uma que o disparador já
 * pegou (`sending`) ou encerrou responde 409 — cancelar o que já saiu seria prometer o que não se cumpre.
 */
import { type NextRequest } from "next/server";

import { requestIdDe } from "@/lib/api/request-id";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { MOTIVO_AGENDADA } from "@/lib/mensagens-agendadas/vocabulario";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string; scheduledId: string }>;
}

export async function DELETE(req: NextRequest, { params }: RouteParams): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);
  const authz = await requireRole("agent", { requestId, resource: "conversations" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { user, org } = authz;
  const { id, scheduledId } = await params;

  // A RLS decide se esta pessoa vê a agendada (e portanto a conversa).
  const supabase = await createClient();
  const { data: visivel, error: erroDeLeitura } = await supabase
    .from("scheduled_messages")
    .select("id")
    .eq("id", scheduledId)
    .eq("organization_id", org.orgId)
    .eq("conversation_id", id)
    .maybeSingle();
  if (erroDeLeitura) return fail("internal_error", erroDeLeitura.message, 500, { requestId });
  if (!visivel) return fail("not_found", t("Mensagem agendada não encontrada."), 404, { requestId });

  // O `update ... where status = 'pending'` é o claim: se o disparador pegou a linha entre a leitura e aqui, 0 linhas.
  const admin = createAdminClient();
  const { data: cancelada, error } = await admin
    .from("scheduled_messages")
    .update({
      status: "cancelled",
      outcome_reason: MOTIVO_AGENDADA.cancelada_por_quem_agendou,
      finished_at: new Date().toISOString(),
    })
    .eq("id", scheduledId)
    .eq("organization_id", org.orgId)
    .eq("conversation_id", id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (error) return fail("internal_error", error.message, 500, { requestId });
  if (!cancelada) {
    return fail("state_conflict", t("Esta mensagem já foi enviada ou está sendo enviada."), 409, { requestId });
  }

  void audit({
    action: "scheduled_message.cancelled",
    actorUserId: user.id,
    organizationId: org.orgId,
    resourceType: "scheduled_message",
    resourceId: cancelada.id,
    requestId,
    metadata: { conversation_id: id },
  });
  return ok({ id: cancelada.id, status: "cancelled" }, { requestId });
}
