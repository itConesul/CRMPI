/**
 * GET  /api/v1/units — lista as unidades da organização (agent+)
 * POST /api/v1/units — cria uma unidade (admin)
 *
 * Spec 263, PR1. A unidade é o nível acima do departamento. Esta entrega não muda quem vê o quê.
 * Sem `Idempotency-Key`: o nome é único por organização, então repetir o POST devolve `409 unit_name_taken`
 * em vez de criar uma segunda unidade.
 */
import { type NextRequest } from "next/server";

import { requestIdDe } from "@/lib/api/request-id";
import { ApiError } from "@/lib/api/types";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { validateRequest } from "@/lib/schemas";
import { unitCreateSchema, type UnitCreate } from "@/lib/schemas/units";
import { createClient } from "@/lib/supabase/server";

import { createUnitHandler, listUnitsHandler } from "./_handler";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = requestIdDe(req);
  const authz = await requireRole("agent", { requestId, resource: "units" });
  if (!authz.ok) return authz.response;

  try {
    const { units, has_more } = await listUnitsHandler(await createClient(), {
      organizationId: authz.org.orgId,
      userId: authz.user.id,
      requestId,
      idioma: authz.user.idioma,
    });
    return ok(units, { requestId, meta: { has_more } });
  } catch (err) {
    if (err instanceof ApiError) return fail(err.code, err.message, err.status, { requestId });
    throw err;
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);
  const authz = await requireRole("admin", { requestId, resource: "units" });
  if (!authz.ok) return authz.response;

  try {
    const input = (await validateRequest(unitCreateSchema, req)) as UnitCreate;
    const unit = await createUnitHandler(
      await createClient(),
      { organizationId: authz.org.orgId, userId: authz.user.id, requestId, idioma: authz.user.idioma },
      input,
    );
    return ok(unit, { status: 201, requestId });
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
