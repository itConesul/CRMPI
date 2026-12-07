/**
 * PATCH  /api/v1/units/[id] — renomeia (admin)
 * DELETE /api/v1/units/[id] — apaga (admin); unidade com departamento responde 409 `unit_not_empty`
 *
 * Spec 263, PR1. Apagar nunca desvincula departamento: o admin o tira da unidade antes.
 */
import { type NextRequest } from "next/server";
import { z } from "zod";

import { requestIdDe } from "@/lib/api/request-id";
import { ApiError } from "@/lib/api/types";
import { fail, noContent, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { validateRequest } from "@/lib/schemas";
import { unitPatchSchema, type UnitPatch } from "@/lib/schemas/units";
import { createClient } from "@/lib/supabase/server";

import { deleteUnitHandler, patchUnitHandler, type UnitCtx } from "../_handler";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Papel, id válido e tradução de `ApiError`, comuns aos dois métodos (a guarda de suporte fica em cada handler exportado). */
async function comUnidade(
  req: NextRequest,
  params: Params["params"],
  fazer: (c: UnitCtx, id: string, requestId: string) => Promise<Response>,
): Promise<Response> {
  const requestId = requestIdDe(req);
  const authz = await requireRole("admin", { requestId, resource: "units" });
  if (!authz.ok) return authz.response;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    return fail("not_found", traduzir("Unidade não encontrada.", authz.user.idioma), 404, { requestId });
  }

  try {
    return await fazer(
      { organizationId: authz.org.orgId, userId: authz.user.id, requestId, idioma: authz.user.idioma },
      id,
      requestId,
    );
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

export async function PATCH(req: NextRequest, { params }: Params): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  return comUnidade(req, params, async (c, id, requestId) => {
    const input = (await validateRequest(unitPatchSchema, req)) as UnitPatch;
    return ok(await patchUnitHandler(await createClient(), c, id, input), { requestId });
  });
}

export async function DELETE(req: NextRequest, { params }: Params): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  return comUnidade(req, params, async (c, id, requestId) => {
    await deleteUnitHandler(await createClient(), c, id);
    return noContent(requestId);
  });
}
