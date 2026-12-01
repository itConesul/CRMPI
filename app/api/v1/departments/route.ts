/**
 * GET  /api/v1/departments — lista os setores da organização (agent+)
 * POST /api/v1/departments — cria um setor (admin), com `Idempotency-Key`
 *
 * PRD-01 (#67, T5a). Contrato em `docs/specs/sdd/67-expediente-e-setor/02-design.md` §3.
 */
import { createHash } from "node:crypto";

import { type NextRequest } from "next/server";

import { requestIdDe } from "@/lib/api/request-id";
import { ApiError } from "@/lib/api/types";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { validateRequest } from "@/lib/schemas";
import { departmentCreateSchema, type DepartmentCreate } from "@/lib/schemas/departments";
import { createClient } from "@/lib/supabase/server";

import { createDepartmentHandler, listDepartmentsHandler } from "./_handler";

export const dynamic = "force-dynamic";

const ENDPOINT = "/api/v1/departments";

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = requestIdDe(req);
  const authz = await requireRole("agent", { requestId, resource: "departments" });
  if (!authz.ok) return authz.response;

  try {
    const { departments, has_more } = await listDepartmentsHandler(await createClient(), {
      organizationId: authz.org.orgId,
      userId: authz.user.id,
      requestId,
      idioma: authz.user.idioma,
    });
    return ok(departments, { requestId, meta: { has_more } });
  } catch (err) {
    if (err instanceof ApiError) return fail(err.code, err.message, err.status, { requestId });
    throw err;
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);
  const authz = await requireRole("admin", { requestId, resource: "departments" });
  if (!authz.ok) return authz.response;
  const orgId = authz.org.orgId;

  try {
    const input = (await validateRequest(departmentCreateSchema, req)) as DepartmentCreate;
    const supabase = await createClient();
    const chave = req.headers.get("Idempotency-Key")?.trim().slice(0, 200);

    if (chave) {
      const { data: repetida } = await supabase
        .from("idempotency_keys")
        .select("response_body")
        .eq("organization_id", orgId)
        .eq("key", chave)
        .eq("endpoint", ENDPOINT)
        .maybeSingle();
      if (repetida) return ok(repetida.response_body, { requestId, status: 200 });
    }

    const department = await createDepartmentHandler(
      supabase,
      { organizationId: orgId, userId: authz.user.id, requestId, idioma: authz.user.idioma },
      input,
    );

    if (chave) {
      await supabase.from("idempotency_keys").insert({
        organization_id: orgId,
        key: chave,
        endpoint: ENDPOINT,
        request_hash: createHash("sha256").update(JSON.stringify(input)).digest("hex"),
        response_body: department,
        status_code: 201,
      });
    }
    return ok(department, { status: 201, requestId });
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
