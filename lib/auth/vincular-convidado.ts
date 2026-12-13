/**
 * O vínculo de quem aceitou um convite: a MESMA escrita para quem já tinha conta e para quem acabou de ganhar uma.
 * Organização, papel e convidador vêm exclusivamente do token assinado; o usuário, de quem o servidor autenticou ou criou.
 */
import { cookies } from "next/headers";

import { audit } from "@/lib/audit";
import type { InvitePayload } from "@/lib/auth/invite-token";
import { createAdminClient } from "@/lib/supabase/admin";
import { cookieSecure } from "@/lib/supabase/cookie-secure";

export async function vincularConvidado(
  userId: string,
  payload: InvitePayload,
  metadata: Record<string, unknown> = {},
): Promise<{ ok: true } | { ok: false; error: "invalid_or_expired" | "internal_error" }> {
  const { data: result, error } = await createAdminClient().rpc("fn_accept_team_invite", {
    p_interface_settings: payload.interface_settings ?? { preset: "completa" },
    p_user: userId,
    p_org: payload.organization_id,
    p_role: payload.role,
    p_invited_by: payload.invited_by ?? null,
    p_issued_at: payload.iat ? new Date(payload.iat * 1000).toISOString() : null,
    p_invited_at: new Date((payload.iat ?? payload.exp - 86400) * 1000).toISOString(),
  });
  if (error) return { ok: false, error: error.code === "42501" ? "invalid_or_expired" : "internal_error" };
  if (result.changed) {
    await audit({
      action: "member.accepted",
      actorUserId: userId,
      organizationId: payload.organization_id,
      resourceType: "membership",
      resourceId: result.id,
      metadata: { invite_id: payload.invite_id, role: payload.role, ...metadata },
    });
  }
  return { ok: true };
}

export async function fixarOrganizacaoAtiva(organizationId: string): Promise<void> {
  (await cookies()).set("active_org", organizationId, {
    httpOnly: true,
    sameSite: "strict",
    secure: cookieSecure(),
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}
