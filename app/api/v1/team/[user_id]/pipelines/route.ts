/**
 * GET /api/v1/team/[user_id]/pipelines — funis que a pessoa vê (manager+)
 * PUT /api/v1/team/[user_id]/pipelines — substitui a lista inteira (só admin, D4)
 *
 * Spec 263, PR3. O mesmo vínculo de `PUT /pipelines/[id]/access`, pelo lado da pessoa ("Funis liberados"). Só GUARDA.
 */
import { type NextRequest } from "next/server";

import { ok } from "@/lib/api/wrappers";
import { comVinculo } from "@/lib/acesso/rota";
import { lerVinculos, setUserPipelines } from "@/lib/acesso/vinculos";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { validateRequest } from "@/lib/schemas";
import { userPipelinesSchema, type UserPipelinesInput } from "@/lib/schemas/acesso";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ user_id: string }> };

export async function GET(req: NextRequest, { params }: Params): Promise<Response> {
  return comVinculo(req, params, "user_id", "manager", "user_pipeline_access", async (c, id, requestId) =>
    ok({ pipeline_ids: await lerVinculos(await createClient(), c, "user_pipeline_access", { col: "user_id", val: id }, "pipeline_id") }, { requestId }),
  );
}

export async function PUT(req: NextRequest, { params }: Params): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  return comVinculo(req, params, "user_id", "admin", "user_pipeline_access", async (c, id, requestId) => {
    const input = (await validateRequest(userPipelinesSchema, req)) as UserPipelinesInput;
    const r = await setUserPipelines(await createClient(), c, id, input.pipeline_ids);
    return ok({ pipeline_ids: r.ids, added: r.added, removed: r.removed }, { requestId });
  });
}
