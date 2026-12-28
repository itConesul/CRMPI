import Link from "next/link";

import { LoginForm } from "@/components/auth/LoginForm";
import { branding } from "@/lib/branding";
import { NOME_DO_CONE } from "@/lib/branding/cone-sul";
import { unidadesDaFachada } from "@/lib/branding/fachada";
import { marcaDaSaida } from "@/lib/branding/saida";
import { createClient } from "@/lib/supabase/server";
import { normalizarIdioma } from "@/lib/i18n/idiomas";
import { traduzir } from "@/lib/i18n/dicionario";

export const metadata = { title: "Entrar" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reset?: string; error?: string; email?: string }>;
}) {
  const { next, reset, error, email } = await searchParams;
  // O e-mail só vem preenchido quando a pessoa chega do link de um convite
  // (`/team/accept-invite/…`): é o e-mail do convite, e digitá-lo de novo é um
  // passo a mais que o sistema já resolveu. Fora desse caso, a tela segue vazia.
  const emailDoConvite =
    next?.startsWith("/team/accept-invite/") && email && email.length <= 254 ? email : undefined;
  // Fora da árvore de `app/app/layout.tsx` — sem `IdiomaProvider` do lado do
  // servidor (o cliente já tem o seu, montado em `app/(public)/layout.tsx`).
  // Quase nunca há sessão aqui (é a própria tela de entrar), mas resolve do
  // mesmo jeito por segurança — `user` opcional.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const idioma = normalizarIdioma(
    (user?.user_metadata?.locale as string | undefined) ?? null,
  );
  const t = (texto: string) => traduzir(texto, idioma);

  // Com unidades de negócio na fachada, o NOME do sistema vira o título e elas vêm embaixo; o nome é o da tela de Marca (banco),
  // o mesmo da aba. Sem elas, a tela é a de sempre.
  const unidades = await unidadesDaFachada();
  const marca = unidades.length > 0 ? await marcaDaSaida(null) : null;
  const titulo = marca ? marca.nome : t("Entrar");
  const subtitulo = marca
    ? [...(marca.logoUrl ? [] : [NOME_DO_CONE]), ...unidades.map((u) => u.nome)].join(" · ")
    : branding().name;

  return (
    <div className="space-y-6">
      <div className="space-y-1.5 text-center">
        <h1 className="font-serif text-3xl font-bold tracking-tight text-accent">{titulo}</h1>
        <p className={`text-[11px] font-black uppercase text-gold-ink ${marca ? "tracking-[0.12em]" : "tracking-[0.25em]"}`}>
          {subtitulo}
        </p>
      </div>
      {reset === "success" && (
        <div
          className="rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm"
          role="status"
        >
          {t("Senha redefinida com sucesso. Entre com a nova senha.")}
        </div>
      )}
      {error === "link_invalido" && (
        <div
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          role="alert"
        >
          {t("Link inválido ou expirado. Peça um novo em Recuperar senha ou refaça o cadastro.")}
        </div>
      )}
      {/*
        Os dois avisos abaixo chegaram por frentes diferentes e falam de erros
        diferentes — o merge os pôs no mesmo lugar, e ficar com um só apagaria um
        diagnóstico inteiro da tela de login.
      */}
      {error === "convite_invalido" && (
        <div
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          role="alert"
        >
          {t(
            "Sua conta foi confirmada, mas o convite não vale mais — ele expirou ou foi emitido para outro e-mail. Peça um novo a quem te convidou. Não criamos uma empresa nova para você, porque não era isso que você estava fazendo.",
          )}
        </div>
      )}
      {error === "template_padrao" && (
        <div
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          role="alert"
        >
          {t(
            "Este link veio do modelo de e-mail padrão do Supabase, que não fecha o acesso nesta instalação — pedir outro link não resolve. Quem administra o sistema precisa configurar os e-mails de acesso (",
          )}
          <code>marca-emails.sh</code>
          {t(", no kit de instalação).")}
        </div>
      )}
      {error === "provisionamento" && (
        <div
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          role="alert"
        >
          {t(
            "Sua conta foi confirmada, mas houve um erro ao preparar seu ambiente. Tente entrar novamente em instantes.",
          )}
        </div>
      )}
      <LoginForm next={next} emailInicial={emailDoConvite} />
      <div className="space-y-2 text-center text-sm">
        <p>
          <Link
            href="/login/forgot"
            className="text-[11px] font-black uppercase tracking-widest text-gold-ink hover:underline"
          >
            {t("Esqueci minha senha")}
          </Link>
        </p>
      </div>
    </div>
  );
}
