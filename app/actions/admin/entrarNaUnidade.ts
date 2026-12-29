"use server";

import { setActiveOrg } from "@/app/actions/shell/setActiveOrg";
import { audit } from "@/lib/audit";
import { requirePlatformAdmin } from "@/lib/auth/requirePlatformAdmin";
import { mfaEmDivida } from "@/lib/auth/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * O administrador da plataforma entra em QUALQUER unidade de negócio ativa (decisão do dono, 2026-12-29).
 *
 * Quem já participa só troca de unidade, com o papel que tem. Quem não participa passa a participar como `admin`: vira um vínculo
 * de verdade, visível em Equipe e removível lá, em vez de um desvio invisível da RLS. `setActiveOrg` continua exigindo vínculo de
 * todo mundo; o que muda é que aqui ele é criado antes. Administrador `support_readonly` e sessão de acompanhamento não entram.
 */
export async function entrarNaUnidade(orgId: string): Promise<{ ok: boolean; error?: string }> {
  const { user, platformAdmin } = await requirePlatformAdmin();
  const troca = await setActiveOrg(orgId);
  // `forbidden` = UUID válido, sem acompanhamento, sem dívida de MFA, e só falta o vínculo. Qualquer outra recusa vale como está.
  if (troca.ok || troca.error !== "forbidden") return troca;
  if (platformAdmin.scope !== "full" || (await mfaEmDivida())) return troca;

  const db = createAdminClient();
  const { data: org, error: erroDaOrg } = await db
    .from("organizations")
    .select("id")
    .eq("id", orgId)
    .eq("status", "active")
    .maybeSingle();
  if (erroDaOrg) return { ok: false, error: "internal_error" };
  if (!org) return { ok: false, error: "inactive_organization" };

  const agora = new Date().toISOString();
  const { data: vinculo, error } = await db
    .from("user_organizations")
    .upsert(
      {
        organization_id: org.id,
        user_id: user.id,
        role: "admin",
        invited_by: user.id,
        invited_at: agora,
        accepted_at: agora,
        revoked_at: null,
      },
      { onConflict: "user_id,organization_id" },
    )
    .select("id")
    .single();
  if (error) return { ok: false, error: "internal_error" };

  await audit({
    action: "member.accepted",
    actorUserId: user.id,
    actingAsPlatformAdmin: true,
    bypassedRls: true,
    organizationId: org.id,
    resourceType: "membership",
    resourceId: vinculo.id,
    metadata: { role: "admin", origem: "administrador_da_plataforma" },
  });
  return setActiveOrg(org.id);
}
