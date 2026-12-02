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
import { logger } from "@/lib/logger";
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
    // A coluna é `bytea`: o PostgREST a lê e a grava como `\x` + hexadecimal. É este mesmo valor que se compara no retry.
    const hash = `\\x${createHash("sha256").update(JSON.stringify(input)).digest("hex")}`;

    /** A chave guardada que ainda vale: as que passaram de 24 h (`expires_at`) NÃO reproduzem. */
    const lerChave = async () => {
      const { data } = await supabase
        .from("idempotency_keys")
        .select("request_hash, response_body")
        .eq("organization_id", orgId)
        .eq("key", chave!)
        .eq("endpoint", ENDPOINT)
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();
      return data as { request_hash: string; response_body: unknown } | null;
    };
    /** Mesmo corpo: reproduz a resposta guardada. Outro corpo com a mesma chave: recusa, sem gravar. */
    const decidir = (guardada: { request_hash: string; response_body: unknown }): Response => {
      if (guardada.request_hash !== hash) {
        return fail(
          "idempotency_conflict",
          traduzir("Esta Idempotency-Key já foi usada com outro corpo.", authz.user.idioma),
          409,
          { requestId },
        );
      }
      const res = ok(guardada.response_body, { requestId, status: 200 });
      res.headers.set("Idempotent-Replay", "true");
      return res;
    };

    if (chave) {
      const guardada = await lerChave();
      if (guardada) return decidir(guardada);
    }

    let company;
    try {
      company = await createCompanyHandler(
        supabase,
        { organizationId: orgId, userId: authz.user.id, requestId, idioma: authz.user.idioma },
        input,
      );
    } catch (err) {
      // Corrida: a outra requisição com a mesma chave criou a empresa primeiro (o CNPJ colide). Se ela já guardou, reproduz.
      if (chave && err instanceof ApiError && err.code === "company_cnpj_taken") {
        const guardada = await lerChave();
        if (guardada) return decidir(guardada);
      }
      throw err;
    }

    if (chave) {
      const { error: erroDaChave } = await supabase.from("idempotency_keys").insert({
        organization_id: orgId,
        key: chave,
        endpoint: ENDPOINT,
        request_hash: hash,
        response_body: company,
        status_code: 201,
      });
      if (erroDaChave?.code === "23505") {
        const guardada = await lerChave();
        if (guardada && guardada.request_hash === hash) return decidir(guardada);
        logger.warn("companies_chave_de_idempotencia_ja_usada", { organizationId: orgId, requestId });
      } else if (erroDaChave) {
        // A empresa JÁ foi criada: não se desfaz por causa da chave. Só o retry deixa de ser idempotente.
        logger.warn("companies_chave_de_idempotencia_nao_guardada", { organizationId: orgId, requestId, detalhe: erroDaChave.message });
      }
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
