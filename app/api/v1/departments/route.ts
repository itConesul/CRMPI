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
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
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

    let department;
    try {
      department = await createDepartmentHandler(
        supabase,
        { organizationId: orgId, userId: authz.user.id, requestId, idioma: authz.user.idioma },
        input,
      );
    } catch (err) {
      // Corrida: a outra requisição com a mesma chave criou o setor primeiro. Se a chave dela já foi guardada, reproduz.
      if (chave && err instanceof ApiError && err.code === "department_name_taken") {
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
        response_body: department,
        status_code: 201,
      });
      if (erroDaChave?.code === "23505") {
        // Outra requisição guardou a chave entre a leitura e agora: se foi o MESMO corpo, reproduz o que ela guardou.
        const guardada = await lerChave();
        if (guardada && guardada.request_hash === hash) return decidir(guardada);
        logger.warn("departments_chave_de_idempotencia_ja_usada", { organizationId: orgId, requestId });
      } else if (erroDaChave) {
        // O setor JÁ foi criado: não se desfaz por causa da chave. Só o retry deixa de ser idempotente.
        logger.warn("departments_chave_de_idempotencia_nao_guardada", { organizationId: orgId, requestId, detalhe: erroDaChave.message });
      }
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
