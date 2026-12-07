/**
 * GET /api/v1/team/[user_id]/units — unidades que a pessoa gerencia (manager+)
 * PUT /api/v1/team/[user_id]/units — substitui a lista inteira (só admin, D5/Q-7)
 *
 * Spec 263, PR3. Só GUARDA: o alcance do gerente por unidade passa a valer no PR4b.
 */
import { type NextRequest } from "next/server";

import { ok } from "@/lib/api/wrappers";
import { comVinculo } from "@/lib/acesso/rota";
import { lerVinculos, setManagerUnits } from "@/lib/acesso/vinculos";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { validateRequest } from "@/lib/schemas";
import { managerUnitsSchema, type ManagerUnitsInput } from "@/lib/schemas/acesso";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ user_id: string }> };

export async function GET(req: NextRequest, { params }: Params): Promise<Response> {
  return comVinculo(req, params, "user_id", "manager", "manager_units", async (c, id, requestId) =>
    ok({ unit_ids: await lerVinculos(await createClient(), c, "manager_units", { col: "user_id", val: id }, "unit_id") }, { requestId }),
  );
}

export async function PUT(req: NextRequest, { params }: Params): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  return comVinculo(req, params, "user_id", "admin", "manager_units", async (c, id, requestId) => {
    const input = (await validateRequest(managerUnitsSchema, req)) as ManagerUnitsInput;
    const r = await setManagerUnits(await createClient(), c, id, input.unit_ids);
    return ok({ unit_ids: r.ids, added: r.added, removed: r.removed }, { requestId });
  });
}
