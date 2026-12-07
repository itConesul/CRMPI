/**
 * PUT /api/v1/pipelines/[id]/department — liga o funil a um departamento, ou `null` para desligar (só admin, Q-7)
 *
 * Spec 263, PR3. Rota própria, e não campo do PATCH do funil: o PATCH é de `manager`, e esta decisão é do `admin`.
 * Só GUARDA: passa a valer para quem vê o quê no PR4b.
 */
import { type NextRequest } from "next/server";

import { ok } from "@/lib/api/wrappers";
import { comVinculo } from "@/lib/acesso/rota";
import { setPipelineDepartment } from "@/lib/acesso/vinculos";
import { pipelineDepartmentSchema, type PipelineDepartmentInput } from "@/lib/schemas/acesso";
import { requestIdDe } from "@/lib/api/request-id";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { validateRequest } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

export async function PUT(req: NextRequest, { params }: Params): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = requestIdDe(req);
  const authz = await requireRole("admin", { requestId, resource: "crm_pipelines" });
  if (!authz.ok) return authz.response;
  return comVinculo(requestId, authz, params, "id", async (c, id) => {
    const input = (await validateRequest(pipelineDepartmentSchema, req)) as PipelineDepartmentInput;
    return ok(await setPipelineDepartment(await createClient(), c, id, input.department_id), { requestId });
  });
}
