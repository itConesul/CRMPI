/**
 * GET    /api/v1/companies/[id] — empresa, contatos e negócios deles (viewer+)
 * PATCH  /api/v1/companies/[id] — altera (agent+)
 * DELETE /api/v1/companies/[id] — apaga (manager+); contatos e negócios ficam
 */
import { type NextRequest } from "next/server";
import { z } from "zod";

import { requestIdDe } from "@/lib/api/request-id";
import { ApiError } from "@/lib/api/types";
import { fail, noContent, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import type { Role } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { validateRequest } from "@/lib/schemas";
import { companyPatchSchema, type CompanyPatch } from "@/lib/schemas/companies";
import { createClient } from "@/lib/supabase/server";

import { deleteCompanyHandler, getCompanyHandler, patchCompanyHandler, type CompanyCtx } from "../_handler";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Papel, id válido e tradução de `ApiError`, comuns aos três métodos. */
async function comEmpresa(
  req: NextRequest,
  params: Params["params"],
  papel: Role,
  fazer: (c: CompanyCtx, id: string, requestId: string) => Promise<Response>,
): Promise<Response> {
  const requestId = requestIdDe(req);
  const authz = await requireRole(papel, { requestId, resource: "companies" });
  if (!authz.ok) return authz.response;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    return fail("not_found", traduzir("Empresa não encontrada.", authz.user.idioma), 404, { requestId });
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

export async function GET(req: NextRequest, { params }: Params): Promise<Response> {
  return comEmpresa(req, params, "viewer", async (c, id, requestId) =>
    ok(await getCompanyHandler(await createClient(), c, id), { requestId }),
  );
}

export async function PATCH(req: NextRequest, { params }: Params): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  return comEmpresa(req, params, "agent", async (c, id, requestId) => {
    const input = (await validateRequest(companyPatchSchema, req)) as CompanyPatch;
    return ok(await patchCompanyHandler(await createClient(), c, id, input), { requestId });
  });
}

export async function DELETE(req: NextRequest, { params }: Params): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  return comEmpresa(req, params, "manager", async (c, id, requestId) => {
    await deleteCompanyHandler(await createClient(), c, id);
    return noContent(requestId);
  });
}
