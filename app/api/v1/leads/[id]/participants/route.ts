/**
 * POST /api/v1/leads/[id]/participants — vincula OUTRA pessoa ao negócio, com um papel opcional (negocio-como-centro, RF-2).
 * `agent`+; a pessoa tem de estar no alcance de quem vincula; a principal do negócio não entra aqui. 1 audit + 1 evento.
 * A regra mora em `lib/leads/participantes.ts`.
 */
import { requireSupportWrite } from "@/lib/impersonate/support";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { requestIdDe } from "@/lib/api/request-id";
import { ApiError } from "@/lib/api/types";
import { ok, fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { adicionarParticipante } from "@/lib/leads/participantes";
import { participanteDoNegocioSchema, validateRequest } from "@/lib/schemas";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return fail("not_found", "Negócio não encontrado.", 404, { requestId });

  const authz = await requireRole("agent", { requestId, resource: "crm_leads" });
  if (!authz.ok) return authz.response;

  try {
    const input = await validateRequest(participanteDoNegocioSchema, req);
    const participante = await adicionarParticipante(
      await createClient(),
      createAdminClient(),
      { organizationId: authz.org.orgId, actorUserId: authz.user.id, requestId, idioma: authz.user.idioma },
      id,
      input,
    );
    return ok(participante, { requestId, status: 201 });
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
