/**
 * /team/accept-invite/[token] — public route (added to PUBLIC_PATHS).
 *
 * Behavior matrix:
 *  - Invalid/expired token         → render error
 *  - Unauthenticated user          → has account: redirect /login?next=...&email=...
 *                                    no account: set-password form (server creates the user)
 *                                    unknown (lookup failed): same form + login link
 *  - Authenticated, email mismatch → render mismatch + sign-out CTA
 *  - Authenticated, email match    → form posts to Server Action which inserts
 *                                    membership and redirects to /app/inbox
 */
import Link from "next/link";
import { redirect } from "next/navigation";

import { contaExistePorEmail } from "@/lib/auth/conta-existe";
import { destinoDoConvite } from "@/lib/auth/destino-do-convite";
import { verifyInviteToken } from "@/lib/auth/invite-token";
import { authRateLimited, AUTH_LIMITS } from "@/lib/auth/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { AcceptInviteForm } from "./AcceptInviteForm";
import { NewAccountInviteForm } from "./NewAccountInviteForm";
import { normalizarIdioma } from "@/lib/i18n/idiomas";
import { traduzir } from "@/lib/i18n/dicionario";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ token: string }>;
}

export default async function AcceptInvitePage({ params }: PageProps) {
  const { token } = await params;

  // Rota pública, fora da árvore de `app/app/layout.tsx` — sem `IdiomaProvider`,
  // então resolve o idioma direto, como `admin/forbidden/page.tsx`. Buscado
  // ANTES do teto de tentativas e da validação do token porque toda ramificação
  // abaixo (inclusive as de erro) precisa do mesmo idioma — quem ainda não tem
  // conta cai no ramo sem `user` e cai no idioma padrão.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const idioma = normalizarIdioma(
    (user?.user_metadata?.locale as string | undefined) ?? null,
  );
  const t = (texto: string) => traduzir(texto, idioma);

  // O gargalo de enumeração é AQUI, não no aceite: a rota é pública e cada
  // GET testa um token. Sem teto, varrer o espaço de tokens sai de graça
  // (issue #64). Barrar antes de verificar mantém a resposta indistinguível
  // entre token válido e inválido para quem está varrendo.
  if (await authRateLimited("invite_accept", null, AUTH_LIMITS.invite_accept)) {
    return (
      <Shell>
        <h1 className="font-serif text-2xl font-bold">{t("Muitas tentativas")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("Aguarde alguns minutos e abra o link do convite de novo.")}
        </p>
      </Shell>
    );
  }

  const payload = verifyInviteToken(token);

  if (!payload) {
    return (
      <Shell>
        <h1 className="font-serif text-2xl font-bold">{t("Convite inválido ou expirado")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t(
            "Este link não é válido ou já passou da janela de 24h. Peça um novo convite ao admin do tenant.",
          )}
        </p>
      </Shell>
    );
  }

  if (!user) {
    // O convite já diz o e-mail, e o servidor sabe se ele tem conta: quem decide o caminho é o sistema, não a pessoa
    // (issue #52). Tem conta → login (volta aqui depois). Não tem → define a senha aqui mesmo; não existe cadastro público.
    // Sem resposta da consulta, mostra o formulário e o link de login: a action recusa conta que já existe.
    const destino = destinoDoConvite(token, payload.email, await contaExistePorEmail(payload.email));
    if (destino.tipo === "entrar") redirect(destino.href);

    const next = encodeURIComponent(`/team/accept-invite/${token}`);
    return (
      <Shell>
        <h1 className="font-serif text-2xl font-bold">{t("Você foi convidado")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("Para aceitar o convite como")} <strong>{payload.role}</strong>, {t("crie a sua senha.")}
        </p>
        <NewAccountInviteForm
          token={token}
          email={payload.email}
          textos={{
            senha: t("Senha"),
            confirmar: t("Confirmar senha"),
            entrar: t("Criar senha e entrar"),
            entrando: t("Entrando…"),
            erros: {
              invalid_or_expired: t("Não foi possível aceitar este convite. Ele pode ter vencido ou seu acesso foi revogado. Peça um novo link ao administrador."),
              validation_error: t("A senha precisa ter pelo menos 8 caracteres e ser igual nos dois campos."),
              rate_limited: t("Muitas tentativas. Aguarde alguns minutos."),
              already_authenticated: t("Saia da conta atual e abra o link do convite de novo."),
              account_exists: t("Já existe uma conta para este e-mail. Entre, ou use Esqueci minha senha."),
              internal_error: t("Erro interno. Tente de novo em instantes."),
            },
          }}
        />
        <p className="mt-4 text-center text-sm">
          <Link href={`/login?next=${next}`} className="underline underline-offset-4">
            {t("Já tenho conta")}
          </Link>
        </p>
      </Shell>
    );
  }

  const userEmail = (user.email ?? "").trim().toLowerCase();
  if (userEmail !== payload.email.trim().toLowerCase()) {
    return (
      <Shell>
        <h1 className="font-serif text-2xl font-bold">{t("Email não corresponde")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("Você está logado como")} <strong>{user.email}</strong>,{" "}
          {t("mas o convite foi enviado para")} <strong>{payload.email}</strong>.{" "}
          {t("Saia e faça login com o email correto.")}
        </p>
        <form action="/api/auth/signout" method="post" className="mt-4">
          <button
            type="submit"
            className="rounded-xl border px-4 py-2 text-sm font-medium hover:bg-accent"
          >
            {t("Sair")}
          </button>
        </form>
      </Shell>
    );
  }

  return (
    <Shell>
      <h1 className="font-serif text-2xl font-bold">{t("Aceitar convite")}</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {t("Você foi convidado para entrar como")} <strong>{payload.role}</strong>.{" "}
        {t("Confirme abaixo para ativar seu acesso.")}
      </p>
      <AcceptInviteForm token={token} label={t("Aceitar convite")} pendingLabel={t("Confirmando…")} failureLabel={t("Não foi possível aceitar este convite. Ele pode ter vencido ou seu acesso foi revogado. Peça um novo link ao administrador.")} />
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border bg-card p-8 shadow-sm">{children}</div>
    </div>
  );
}
