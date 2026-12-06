/**
 * GET /api/v1/departments/[id]/members — os operadores do setor, só membros ativos da organização (manager+)
 * PUT /api/v1/departments/[id]/members — substitui a lista inteira (manager+, decisão A)
 *
 * PRD-01 (#67, T5b). Criar, renomear e apagar o setor segue só do `admin`.
 */
import { type NextRequest } from "next/server";
import { z } from "zod";

import { requestIdDe } from "@/lib/api/request-id";
import { ApiError } from "@/lib/api/types";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { validateRequest } from "@/lib/schemas";
import { departmentMembersSchema, type DepartmentMembers } from "@/lib/schemas/departments";
import { createClient } from "@/lib/supabase/server";

import { listDepartmentMembersHandler, setDepartmentMembersHandler, type DepartmentCtx } from "../../_handler";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Papel, id válido e tradução de `ApiError`. A guarda de suporte fica em cada handler que escreve. */
async function comSetor(
  req: NextRequest,
  params: Params["params"],
  fazer: (c: DepartmentCtx, id: string, requestId: string) => Promise<Response>,
): Promise<Response> {
  const requestId = requestIdDe(req);
  const authz = await requireRole("manager", { requestId, resource: "departments" });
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

export async function GET(req: NextRequest, { params }: Params): Promise<Response> {
  return comSetor(req, params, async (c, id, requestId) =>
    ok(await listDepartmentMembersHandler(await createClient(), c, id), { requestId }),
  );
}

export async function PUT(req: NextRequest, { params }: Params): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  return comSetor(req, params, async (c, id, requestId) => {
    const input = (await validateRequest(departmentMembersSchema, req)) as DepartmentMembers;
    return ok(await setDepartmentMembersHandler(await createClient(), c, id, input), { requestId });
  });
}
