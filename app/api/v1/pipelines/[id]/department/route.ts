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
import { requireSupportWrite } from "@/lib/impersonate/support";
import { validateRequest } from "@/lib/schemas";
import { pipelineDepartmentSchema, type PipelineDepartmentInput } from "@/lib/schemas/acesso";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

export async function PUT(req: NextRequest, { params }: Params): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  return comVinculo(req, params, "id", "admin", "crm_pipelines", async (c, id, requestId) => {
    const input = (await validateRequest(pipelineDepartmentSchema, req)) as PipelineDepartmentInput;
    return ok(await setPipelineDepartment(await createClient(), c, id, input.department_id), { requestId });
  });
}
