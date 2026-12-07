/**
 * POST /api/v1/settings/unit-access/grant-all — o atalho EXPLÍCITO "liberar todos os funis atuais aos atendentes atuais" (`admin`)
 *
 * Spec 263, PR8 (RF-15). Insere o que falta em `user_pipeline_access` para todo `agent` e `viewer` ativo × todo funil não
 * arquivado. Idempotente, e nunca remove acesso. NÃO liga o interruptor: serve a quem quer ligar sem esconder nada de ninguém no
 * primeiro dia. Auditado com a contagem.
 */
import type { NextRequest } from "next/server";

import { requestIdDe } from "@/lib/api/request-id";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);
  const authz = await requireRole("admin", { requestId, resource: "settings_unit_access" });
  if (!authz.ok) return authz.response;
  const { user, org } = authz;

  const { data, error } = await createAdminClient().rpc("fn_unit_access_grant_all", { p_org: org.orgId, p_actor: user.id });
  if (error) {
    logger.error("[unit-access] grant-all falhou", { requestId, organizationId: org.orgId, detalhe: error.message });
    return fail("internal_error", traduzir("Erro interno. Tente de novo em instantes.", user.idioma), 500, { requestId });
  }
  const concedidos = typeof data === "number" ? data : 0;
  if (concedidos > 0) {
    void audit({
      action: "unit_access.grant_all",
      actorUserId: user.id,
      organizationId: org.orgId,
      resourceType: "organization",
      resourceId: org.orgId,
      requestId,
      metadata: { granted: concedidos },
    });
  }
  return ok({ granted: concedidos }, { requestId });
}
