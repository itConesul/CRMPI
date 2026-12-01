/**
 * GET  /api/v1/companies — lista (viewer+)
 * POST /api/v1/companies — cria (agent+), com `Idempotency-Key`
 */
import { createHash } from "node:crypto";

import { type NextRequest } from "next/server";

import { requestIdDe } from "@/lib/api/request-id";
import { ApiError } from "@/lib/api/types";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { validateRequest } from "@/lib/schemas";
import { companyCreateSchema, companyListQuerySchema, type CompanyCreate } from "@/lib/schemas/companies";
import { createClient } from "@/lib/supabase/server";

import { createCompanyHandler, listCompaniesHandler } from "./_handler";

export const dynamic = "force-dynamic";

const ENDPOINT = "/api/v1/companies";

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = requestIdDe(req);
  const authz = await requireRole("viewer", { requestId, resource: "companies" });
  if (!authz.ok) return authz.response;

  const url = new URL(req.url);
  const parsed = companyListQuerySchema.safeParse({
    search: url.searchParams.get("search") ?? undefined,
    cursor: url.searchParams.get("cursor") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
  });
  if (!parsed.success) {
    return fail("validation_failed", traduzir("Query inválida.", authz.user.idioma), 422, { requestId });
  }

  try {
    const { companies, cursor, has_more } = await listCompaniesHandler(
      await createClient(),
      { organizationId: authz.org.orgId, userId: authz.user.id, requestId, idioma: authz.user.idioma },
      parsed.data,
    );
    return ok(companies, { requestId, meta: { cursor, has_more } });
  } catch (err) {
    if (err instanceof ApiError) return fail(err.code, err.message, err.status, { requestId });
    throw err;
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);
  const authz = await requireRole("agent", { requestId, resource: "companies" });
  if (!authz.ok) return authz.response;
  const orgId = authz.org.orgId;

  try {
    const input = (await validateRequest(companyCreateSchema, req)) as CompanyCreate;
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

    const company = await createCompanyHandler(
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
        response_body: company,
        status_code: 201,
      });
    }
    return ok(company, { status: 201, requestId });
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
