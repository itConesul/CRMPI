"use server";
/**
 * Aceite de convite por quem não tem conta. Não existe cadastro público: o SERVIDOR cria o usuário (service role), com o
 * e-mail do token assinado e já confirmado (o convite chegou nele), grava o vínculo e abre a sessão. Do navegador vem só a
 * senha.
 *
 * ⚠️ Conta que já existe nunca é tocada: o link vale 24h, e mexer nela faria dele um "trocar a senha de quem foi
 * convidado". Quem já tem conta entra por `/login` (ou recupera a senha).
 */
import { redirect } from "next/navigation";

import { verifyInviteToken } from "@/lib/auth/invite-token";
import { authRateLimited, AUTH_LIMITS } from "@/lib/auth/rate-limit";
import { senhaDoConviteSchema, type SenhaDoConviteInput } from "@/lib/auth/schemas";
import { fixarOrganizacaoAtiva, vincularConvidado } from "@/lib/auth/vincular-convidado";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type ContaNovaResult = {
  ok: false;
  error:
    | "invalid_or_expired"
    | "validation_error"
    | "rate_limited"
    | "already_authenticated"
    | "account_exists"
    | "internal_error";
};

export async function aceitarConviteComContaNova(token: string, input: SenhaDoConviteInput): Promise<ContaNovaResult> {
  if (await authRateLimited("invite_accept", null, AUTH_LIMITS.invite_accept)) {
    return { ok: false, error: "rate_limited" };
  }
  const payload = verifyInviteToken(token);
  if (!payload) return { ok: false, error: "invalid_or_expired" };
  const senha = senhaDoConviteSchema.safeParse(input);
  if (!senha.success) return { ok: false, error: "validation_error" };

  const supabase = await createClient();
  const {
    data: { user: sessao },
  } = await supabase.auth.getUser();
  if (sessao) return { ok: false, error: "already_authenticated" };

  const email = payload.email.trim().toLowerCase();
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.createUser({ email, password: senha.data.password, email_confirm: true });
  if (error || !data.user) {
    return { ok: false, error: error?.code === "email_exists" ? "account_exists" : "internal_error" };
  }

  const vinculo = await vincularConvidado(data.user.id, payload, { account_created: true });
  if (!vinculo.ok) {
    // Sem vínculo a conta não serve para nada e impediria um convite novo de funcionar por este caminho.
    await admin.auth.admin.deleteUser(data.user.id);
    return vinculo;
  }

  const { error: loginError } = await supabase.auth.signInWithPassword({ email, password: senha.data.password });
  // A conta e o vínculo existem; se a sessão não abriu, a pessoa entra pela tela de login.
  if (loginError) redirect(`/login?email=${encodeURIComponent(email)}`);

  await fixarOrganizacaoAtiva(payload.organization_id);
  redirect("/app");
}
