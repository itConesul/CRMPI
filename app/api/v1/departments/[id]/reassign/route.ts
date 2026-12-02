/**
 * POST /api/v1/departments/[id]/reassign — move as conversas do setor para outro setor, ou para "sem setor" (admin)
 *
 * PRD-01 (#67, T5c-1). Corpo: `{ to_department_id: uuid }` ou `{ sem_setor: true }`. A volta a "sem setor" é um ato
 * explícito (N1, RF-13). Repetir a chamada é seguro: a segunda não encontra mais conversa no setor e devolve `moved: 0`.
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
import { departmentReassignSchema, type DepartmentReassign } from "@/lib/schemas/departments";
import { createClient } from "@/lib/supabase/server";

import { reassignDepartmentHandler } from "../../_handler";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Params): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);
  const authz = await requireRole("admin", { requestId, resource: "departments" });
  if (!authz.ok) return authz.response;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    return fail("not_found", traduzir("Setor não encontrado.", authz.user.idioma), 404, { requestId });
  }

  try {
    const input = (await validateRequest(departmentReassignSchema, req)) as DepartmentReassign;
    const resultado = await reassignDepartmentHandler(
      await createClient(),
      { organizationId: authz.org.orgId, userId: authz.user.id, requestId, idioma: authz.user.idioma },
      id,
      input,
    );
    return ok(resultado, { requestId });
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
