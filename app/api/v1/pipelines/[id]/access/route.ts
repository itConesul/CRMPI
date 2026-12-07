/**
 * GET /api/v1/pipelines/[id]/access — quem vê este funil (manager+)
 * PUT /api/v1/pipelines/[id]/access — substitui a lista inteira (só admin, Q-7)
 *
 * Spec 263, PR3. Só GUARDA: o acesso passa a valer para quem vê o quê no PR4b, atrás do interruptor de unidades.
 */
import { type NextRequest } from "next/server";

import { ok } from "@/lib/api/wrappers";
import { comVinculo } from "@/lib/acesso/rota";
import { lerVinculos, setPipelineAccess } from "@/lib/acesso/vinculos";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { validateRequest } from "@/lib/schemas";
import { pipelineAccessSchema, type PipelineAccessInput } from "@/lib/schemas/acesso";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params): Promise<Response> {
  return comVinculo(req, params, "id", "manager", "crm_pipelines", async (c, id, requestId) =>
    ok({ user_ids: await lerVinculos(await createClient(), c, "user_pipeline_access", { col: "pipeline_id", val: id }, "user_id") }, { requestId }),
  );
}

export async function PUT(req: NextRequest, { params }: Params): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  return comVinculo(req, params, "id", "admin", "crm_pipelines", async (c, id, requestId) => {
    const input = (await validateRequest(pipelineAccessSchema, req)) as PipelineAccessInput;
    const r = await setPipelineAccess(await createClient(), c, id, input.user_ids);
    return ok({ user_ids: r.ids, added: r.added, removed: r.removed }, { requestId });
  });
}
