import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * POST /api/v1/leads — create lead (handler em ./_handler.ts).
 */
import { type NextRequest } from "next/server";

import { criarComIdempotencia } from "@/lib/api/idempotencia-de-criacao";
import { requestIdDe } from "@/lib/api/request-id";
import { ApiError } from "@/lib/api/types";
import { fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { createLeadSchema, validateRequest, type CreateLeadInput } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/server";

import { createLeadHandler } from "./_handler";

export const dynamic = "force-dynamic";

const ENDPOINT = "/api/v1/leads";

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);

  // spec 13 §4: escrita é agent+ (viewer é read-only).
  const authz = await requireRole("agent", { requestId, resource: "crm_leads" });
  if (!authz.ok) return authz.response;
  const { user: authUser, org: activeOrg } = authz;

  let input;
  try {
    input = await validateRequest(createLeadSchema, req);
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.code, err.message, err.status, {
        details: err.details as Record<string, unknown> | undefined,
        requestId,
      });
    }
    throw err;
  }

  const supabase = await createClient();

  try {
    // `Idempotency-Key` vale para os DOIS caminhos (simples e composto): a rota guarda a resposta e o hash do corpo.
    return await criarComIdempotencia({
      userId: authUser.id,
      organizationId: activeOrg.orgId,
      endpoint: ENDPOINT,
      chave: req.headers.get("Idempotency-Key"),
      corpo: input,
      requestId,
      idioma: authUser.idioma,
      criar: () =>
        createLeadHandler(
          supabase,
          {
            organization_id: activeOrg.orgId,
            actor: { type: "user", id: authUser.id },
            requestId,
            idioma: authUser.idioma,
          },
          input as CreateLeadInput,
          { papel: activeOrg.role },
        ),
    });
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.code, err.message, err.status, { requestId });
    }
    throw err;
  }
}
