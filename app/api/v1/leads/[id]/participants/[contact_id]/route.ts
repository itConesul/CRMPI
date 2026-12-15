/**
 * DELETE /api/v1/leads/[id]/participants/[contact_id] — tira uma pessoa dos participantes do negócio (negocio-como-centro, RF-2).
 * `agent`+; 1 audit + 1 evento. A regra mora em `lib/leads/participantes.ts`.
 */
import { requireSupportWrite } from "@/lib/impersonate/support";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { requestIdDe } from "@/lib/api/request-id";
import { ApiError } from "@/lib/api/types";
import { ok, fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { removerParticipante } from "@/lib/leads/participantes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ id: string; contact_id: string }> },
): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);
  const { id, contact_id: contactId } = await ctx.params;
  const uuid = z.string().uuid();
  if (!uuid.safeParse(id).success || !uuid.safeParse(contactId).success) {
    return fail("not_found", "Participante não encontrado.", 404, { requestId });
  }

  const authz = await requireRole("agent", { requestId, resource: "crm_leads" });
  if (!authz.ok) return authz.response;

  try {
    const r = await removerParticipante(
      await createClient(),
      createAdminClient(),
      { organizationId: authz.org.orgId, actorUserId: authz.user.id, requestId, idioma: authz.user.idioma },
      id,
      contactId,
    );
    return ok(r, { requestId });
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.code, err.message, err.status, {
        details: err.details as Record<string, unknown> | undefined,
        requestId,
      });
    }
    throw err;
  }
}
