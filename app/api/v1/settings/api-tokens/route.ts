import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * GET  /api/v1/settings/api-tokens — list tokens for the active org (no plaintext).
 * POST /api/v1/settings/api-tokens — create token. Plaintext returned UMA VEZ.
 *
 * Token format: `dsk_<8-hex-prefix>_<32-byte-random-base64url>`.
 * Stored as: prefix + sha256(plaintext) bytea — no reversible storage.
 *
 * ALCANCE POR DEPARTAMENTO (#67, T3.6, T5). Cada token diz o que alcança: `organization` (empresa inteira, só por
 * escolha explícita) ou `departments` (os setores escolhidos; sem nenhum, só a conversa sem setor). Omitido na criação,
 * o token nasce `departments` e vazio (RF-2). O alcance só é escrito pelo SERVIDOR: a sessão do admin não tem grant em
 * `api_tokens.department_scope` nem escreve `api_token_departments`, então a criação vai por `fn_criar_api_token`, com o
 * client admin, numa transação (não nasce token com alcance pela metade). A organização vem do cookie e o `created_by`
 * do usuário, nunca do corpo.
 */
import { createHash, randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";

import { requestIdDe } from "@/lib/api/request-id";
import { ok, fail } from "@/lib/api/wrappers";
import { ApiError } from "@/lib/api/types";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import type { EscopoDeDepartamento } from "@/lib/mcp/alcance-do-token";
import { createApiTokenSchema, validateRequest } from "@/lib/schemas";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { traduzir } from "@/lib/i18n/dicionario";

export const dynamic = "force-dynamic";

const SELECT_COLS =
  "id, name, prefix, scopes, last_used_at, expires_at, revoked_at, created_at, department_scope";

/** Erros que `fn_criar_api_token` levanta por entrada inválida: violação de FK (setor de outra organização) e 22023. */
const ERROS_DE_ENTRADA = new Set(["23503", "22023"]);

export async function GET(_req: NextRequest): Promise<Response> {
  const requestId = requestIdDe(_req);
  const authz = await requireRole("admin", { requestId, resource: "api_tokens" });
  if (!authz.ok) return authz.response;
  const { org: activeOrg } = authz;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("api_tokens")
    .select(SELECT_COLS)
    .eq("organization_id", activeOrg.orgId)
    .order("created_at", { ascending: false });
  if (error) return fail("internal_error", error.message, 500, { requestId });

  // Os setores de cada token. Falha FECHADA: sem esta leitura um token restrito apareceria "sem setor", e quem
  // administra concluiria o contrário do que o token alcança. A RLS deixa o admin da organização ler os vínculos.
  const { data: vinculos, error: vinculosErr } = await supabase
    .from("api_token_departments")
    .select("api_token_id, department_id")
    .eq("organization_id", activeOrg.orgId);
  if (vinculosErr) {
    return fail("internal_error", traduzir("Não foi possível ler os departamentos dos tokens.", authz.user.idioma), 500, {
      requestId,
    });
  }

  const setoresPorToken = new Map<string, string[]>();
  for (const v of vinculos ?? []) {
    setoresPorToken.set(v.api_token_id, [...(setoresPorToken.get(v.api_token_id) ?? []), v.department_id]);
  }
  return ok(
    (data ?? []).map((token) => ({ ...token, department_ids: setoresPorToken.get(token.id) ?? [] })),
    { requestId },
  );
}

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);
  const authz = await requireRole("admin", { requestId, resource: "api_tokens" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { user: authUser, org: activeOrg } = authz;

  let input;
  try {
    input = await validateRequest(createApiTokenSchema, req);
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.code, err.message, err.status, {
        details: err.details as Record<string, unknown> | undefined,
        requestId,
      });
    }
    throw err;
  }

  // RF-2: sem escolha explícita, o token é restrito. "Empresa inteira" nunca vem por omissão.
  const departmentScope: EscopoDeDepartamento = input.department_scope ?? "departments";
  const departmentIds = [...new Set(input.department_ids ?? [])];

  const admin = createAdminClient();

  // Setor de outra organização (ou que não existe) → 422 ANTES de criar qualquer coisa. A FK composta da função é a
  // segunda trava, não a primeira: a resposta diz o que está errado, e o cliente não depende de ler um erro de banco.
  if (departmentIds.length > 0) {
    const { data: setores, error: setoresErr } = await admin
      .from("departments")
      .select("id")
      .eq("organization_id", activeOrg.orgId)
      .in("id", departmentIds);
    if (setoresErr) return fail("internal_error", t("Não foi possível criar o token."), 500, { requestId });
    const existentes = new Set((setores ?? []).map((s: { id: string }) => s.id));
    const ausentes = departmentIds.filter((id) => !existentes.has(id));
    if (ausentes.length > 0) {
      return fail("validation_failed", t("Departamento não encontrado nesta organização."), 422, {
        details: { department_ids: ausentes },
        requestId,
      });
    }
  }

  const prefix = `dsk_${randomBytes(4).toString("hex")}`;
  const secret = randomBytes(32).toString("base64url");
  const plaintext = `${prefix}_${secret}`;
  const tokenHash = createHash("sha256").update(plaintext).digest();

  const expiresAt = input.expires_in_days
    ? new Date(Date.now() + input.expires_in_days * 24 * 60 * 60 * 1000).toISOString()
    : null;

  const { data: novoId, error: insErr } = await admin.rpc("fn_criar_api_token", {
    p_organization_id: activeOrg.orgId,
    p_created_by: authUser.id,
    p_name: input.name,
    p_prefix: prefix,
    // bytea: pass as `\x<hex>` literal so PostgREST encodes correctly.
    p_token_hash: `\\x${tokenHash.toString("hex")}`,
    p_scopes: input.scopes,
    p_expires_at: expiresAt,
    p_department_scope: departmentScope,
    p_department_ids: departmentIds,
  });

  if (insErr) {
    // A função recusa o que a rota já barra (P1c): quem não é admin da organização (42501) e escopo fora da lista fechada.
    if (insErr.code === "42501") {
      return fail("forbidden", t("Só o administrador da organização cria token."), 403, { requestId });
    }
    if (insErr.code === "22023" && /escopo/i.test(insErr.message)) {
      return fail("validation_failed", t("Escopo desconhecido."), 422, { requestId });
    }
    if (ERROS_DE_ENTRADA.has(insErr.code)) {
      return fail("validation_failed", t("Departamento não encontrado nesta organização."), 422, { requestId });
    }
    return fail("internal_error", t("Não foi possível criar o token."), 500, { requestId });
  }

  // O audit vem LOGO DEPOIS de a função criar o token e ANTES da releitura: se a releitura falhar (500), o token já foi gravado,
  // e um token sem rastro no audit aparece na lista sem ninguém saber quem o criou (revisão do #234).
  await audit({
    action: "token.created",
    actorUserId: authUser.id,
    organizationId: activeOrg.orgId,
    resourceType: "api_token",
    resourceId: novoId,
    requestId,
    metadata: {
      name: input.name,
      prefix,
      scopes: input.scopes,
      expires_at: expiresAt,
      department_scope: departmentScope,
      department_ids: departmentIds,
    },
  });

  const { data: created, error: leituraErr } = await admin
    .from("api_tokens")
    .select(SELECT_COLS)
    .eq("id", novoId)
    .eq("organization_id", activeOrg.orgId)
    .single();
  if (leituraErr || !created) {
    return fail("internal_error", t("Não foi possível criar o token."), 500, { requestId });
  }

  return ok(
    {
      ...created,
      department_ids: departmentIds,
      plaintext,
      _warning: t("Salve este token agora — ele não será mostrado novamente."),
    },
    { status: 201, requestId },
  );
}
