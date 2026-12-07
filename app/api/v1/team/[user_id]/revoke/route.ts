import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * POST /api/v1/team/[user_id]/revoke — revoke a member.
 *
 * Guardrails:
 *  - Caller must be admin of the active org.
 *  - Cannot revoke self.
 *  - Cannot revoke the last admin.
 */
import type { NextRequest } from "next/server";

import { requestIdDe } from "@/lib/api/request-id";
import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { traduzir } from "@/lib/i18n/dicionario";

export const dynamic = "force-dynamic";

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ user_id: string }> },
): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(_req);
  const { user_id: targetUserId } = await ctx.params;

  const authz = await requireRole("admin", { requestId, resource: "team" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { user: authUser, org: activeOrg } = authz;
  if (targetUserId === authUser.id) {
    return fail("state_conflict", t("Não é possível revogar o próprio acesso."), 409, { requestId });
  }

  const supabase = await createClient();

  const { data: target, error: fetchErr } = await supabase
    .from("user_organizations")
    .select("id, user_id, role, revoked_at")
    .eq("organization_id", activeOrg.orgId)
    .eq("user_id", targetUserId)
    .maybeSingle();
  if (fetchErr) return fail("internal_error", fetchErr.message, 500, { requestId });
  if (!target) return fail("not_found", t("Membro não encontrado."), 404, { requestId });
  if (target.revoked_at) {
    return ok({ user_id: targetUserId, already_revoked: true }, { requestId });
  }

  if (target.role === "admin") {
    const { count, error: countErr } = await supabase
      .from("user_organizations")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", activeOrg.orgId)
      .eq("role", "admin")
      .is("revoked_at", null);
    if (countErr) return fail("internal_error", countErr.message, 500, { requestId });
    if ((count ?? 0) <= 1) {
      return fail(
        "state_conflict",
        t("Não é possível revogar o último admin do tenant."),
        409,
        { requestId },
      );
    }
  }

  const nowIso = new Date().toISOString();
  const { error: updErr } = await supabase
    .from("user_organizations")
    .update({ revoked_at: nowIso, updated_at: nowIso })
    .eq("id", target.id);
  if (updErr) return fail("internal_error", updErr.message, 500, { requestId });

  // As inscrições de push do membro saem junto: o `endpoint` identifica o aparelho (dado pessoal). Quem já não é
  // membro também não recebe por causa do filtro de membro ativo (RF-3), que continua sendo a fonte da verdade; esta
  // limpeza é higiene e não bloqueia a revogação.
  //
  // ⚠️ CLIENT ADMIN, de propósito. A policy `push_subscriptions_own` exige `user_id = auth.uid()`: com o client de
  // SESSÃO o admin apaga 0 linhas, SEM erro, e a inscrição do membro fica (medido). Service role não passa pela RLS, então
  // a organização vem de `requireRole` (nunca do body) e o usuário do caminho, os dois explícitos no filtro.
  const { error: pushErr } = await createAdminClient()
    .from("push_subscriptions")
    .delete()
    .eq("organization_id", activeOrg.orgId)
    .eq("user_id", targetUserId);
  if (pushErr) {
    logger.warn("revogacao_nao_apagou_inscricoes_de_push", { organizationId: activeOrg.orgId, detail: pushErr.message });
  }

  // Os vínculos de setor, de funil e de unidade saem junto (#67, T5b; spec 263): a revogação só preenche `revoked_at`, e
  // a FK composta dos vínculos não enxerga isso. Sem a limpeza, a tela "Salvar acesso" do funil reenviaria o id do ex-membro
  // (que `invalidos` recusa, 422 para sempre) e, se a pessoa fosse reconvidada, os acessos antigos voltariam sozinhos. Todo
  // leitor de vínculos também filtra os revogados, então a falha aqui não abre acesso.
  const adminClient = createAdminClient();
  for (const tabela of ["department_members", "user_pipeline_access", "manager_units"] as const) {
    const { error: vinculoErr } = await adminClient
      .from(tabela)
      .delete()
      .eq("organization_id", activeOrg.orgId)
      .eq("user_id", targetUserId);
    if (vinculoErr) {
      logger.warn("revogacao_nao_apagou_vinculos", { organizationId: activeOrg.orgId, tabela, detail: vinculoErr.message });
    }
  }

  await audit({
    action: "member.revoked",
    actorUserId: authUser.id,
    organizationId: activeOrg.orgId,
    resourceType: "membership",
    resourceId: target.id,
    requestId,
    metadata: { target_user_id: targetUserId, revoked_role: target.role },
  });

  return ok({ user_id: targetUserId, revoked_at: nowIso }, { requestId });
}
