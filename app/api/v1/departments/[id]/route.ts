/**
 * PATCH  /api/v1/departments/[id] — renomeia (admin)
 * DELETE /api/v1/departments/[id] — apaga (admin); setor com conversas responde 409 `department_not_empty`
 *
 * PRD-01 (#67, T5a). Apagar nunca desvincula conversa: o admin as reatribui antes (RF-13, N1).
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
import { departmentPatchSchema, type DepartmentPatch } from "@/lib/schemas/departments";
import { createClient } from "@/lib/supabase/server";

import { deleteDepartmentHandler, patchDepartmentHandler, type DepartmentCtx } from "../_handler";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Papel, id válido e tradução de `ApiError`, comuns aos dois métodos. A guarda de suporte somente leitura NÃO mora aqui:
 * `tests/unit/suporte-cobertura-de-efeitos.test.ts` lê o texto de cada handler exportado e exige `requireSupportWrite(` nele.
 */
async function comSetor(
  req: NextRequest,
  params: Params["params"],
  fazer: (c: DepartmentCtx, id: string, requestId: string) => Promise<Response>,
): Promise<Response> {
  const requestId = requestIdDe(req);
  const authz = await requireRole("admin", { requestId, resource: "departments" });
  if (!authz.ok) return authz.response;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    return fail("not_found", traduzir("Setor não encontrado.", authz.user.idioma), 404, { requestId });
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
  return comSetor(req, params, async (c, id, requestId) => {
    const input = (await validateRequest(departmentPatchSchema, req)) as DepartmentPatch;
    return ok(await patchDepartmentHandler(await createClient(), c, id, input), { requestId });
  });
}

export async function DELETE(req: NextRequest, { params }: Params): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  return comSetor(req, params, async (c, id, requestId) => {
    await deleteDepartmentHandler(await createClient(), c, id);
    return noContent(requestId);
  });
}
