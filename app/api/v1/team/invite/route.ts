import { requireSupportWrite } from "@/lib/impersonate/support";
import { issueInvite } from "@/lib/auth/issue-invite";
import { isServiceRoleConfigured } from "@/lib/audit";
/**
 * POST /api/v1/team/invite — bulk-invite up to 20 emails.
 *
 * Pragmatic MVP: invitations are stateless HMAC tokens (no team_invites table).
 * If a user with that email already has an active membership in the org, we
 * skip with reason `already_member`. Otherwise we sign a 24h token containing
 * a fresh invite_id (uuid) + email + org_id + role and email the link.
 *
 * Membership row is created at /accept-invite time (Server Action) — that's
 * also when audit emits `member.accepted`. Here we audit `member.invited`.
 */
import type { NextRequest } from "next/server";

import { requestIdDe } from "@/lib/api/request-id";
import { ok, fail } from "@/lib/api/wrappers";
import { ApiError } from "@/lib/api/types";

import { requireRole } from "@/lib/auth/require-role";
import { createAdminClient } from "@/lib/supabase/admin";
import { inviteMemberSchema, validateRequest } from "@/lib/schemas";

export const dynamic = "force-dynamic";

interface SentItem {
  email: string;
  invite_id: string;
  expires_at: string;
  email_dispatched: boolean;
  accept_url: string;
}
interface FailedItem {
  email: string;
  reason: string;
}

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);
  const authz = await requireRole("admin", { requestId, resource: "team" });
  if (!authz.ok) return authz.response;
  const { user: authUser, org: activeOrg } = authz;

  let input;
  try {
    input = await validateRequest(inviteMemberSchema, req);
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.code, err.message, err.status, {
        details: err.details as Record<string, unknown> | undefined,
        requestId,
      });
    }
    throw err;
  }

  // Departamentos do convite: só os desta organização (nunca confiar no corpo). Um id alheio recusa o lote inteiro.
  const pedidos = [...new Set(input.invitations.flatMap((i) => i.department_ids ?? []))];
  if (pedidos.length > 0) {
    if (!isServiceRoleConfigured()) return fail("internal_error", "Não foi possível conferir os departamentos.", 500, { requestId });
    const { data: deps, error: eDeps } = await createAdminClient()
      .from("departments")
      .select("id")
      .eq("organization_id", activeOrg.orgId)
      .in("id", pedidos);
    if (eDeps) return fail("internal_error", "Não foi possível conferir os departamentos.", 500, { requestId });
    const existentes = new Set((deps ?? []).map((d) => (d as { id: string }).id));
    const alheios = pedidos.filter((id) => !existentes.has(id));
    if (alheios.length > 0) {
      return fail("validation_failed", "Há departamentos que não são desta unidade de negócio.", 422, {
        details: { department_ids: alheios },
        requestId,
      });
    }
  }

  const sent: SentItem[] = [];
  const failed: FailedItem[] = [];

  const admin = isServiceRoleConfigured() ? createAdminClient() : null;
  const inviterName = authUser.full_name ?? authUser.email ?? "Um colega";
  // Emails com membership ATIVA na org — para pular o reconvite de quem já é membro.
  // O schema `auth` NÃO é acessível via PostgREST (erro "Invalid schema: auth"), então
  // resolvemos email↔usuário pela GoTrue admin API (getUserById) — mesmo padrão de
  // app/api/v1/team/route.ts. N pequeno (poucos membros por org no perfil BPO).
  const memberEmails = new Set<string>();
  if (admin) {
    const { data: members } = await admin
      .from("user_organizations")
      .select("user_id")
      .eq("organization_id", activeOrg.orgId)
      .is("revoked_at", null);
    for (const m of members ?? []) {
      const { data: u } = await admin.auth.admin.getUserById(m.user_id as string);
      const memberEmail = u?.user?.email?.trim().toLowerCase();
      if (memberEmail) memberEmails.add(memberEmail);
    }
  }

  for (const inv of input.invitations) {
    const email = inv.email.trim().toLowerCase();

    // já é membro ativo → pula (não reenvia convite)
    if (memberEmails.has(email)) {
      failed.push({ email, reason: "already_member" });
      continue;
    }

    sent.push(
      await issueInvite({
        email,
        role: inv.role,
        interfaceSettings: inv.interface_settings,
        departmentIds: inv.department_ids,
        organizationId: activeOrg.orgId,
        orgName: activeOrg.name,
        inviterId: authUser.id,
        inviterName,
        requestId,
      }),
    );
  }

  return ok({ sent, failed }, { status: 201, requestId });
}
