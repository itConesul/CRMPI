import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { branding } from "@/lib/branding";
import { traduzir } from "@/lib/i18n/dicionario";

/**
 * Quem está logado e não pertence a organização nenhuma. Não há o que criar aqui: organizações não se abrem por conta
 * própria (o sistema é de uso de uma empresa). A tela explica e dá a saída: pedir o convite, ou sair.
 *
 * FORA de `app/app/**`, como `/login` e `/team/accept-invite`. Chegam aqui o layout de `app/app/`, `app/onboarding/` e o
 * `/auth/confirm`.
 */
export const dynamic = "force-dynamic";

export default async function GetStartedPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (activeOrg) redirect("/app/inbox");
  const t = (texto: string) => traduzir(texto, user.idioma);

  return (
    <main className="bg-muted/40 flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-4 rounded-2xl border bg-background p-6 shadow-sm">
        <p className="text-xs uppercase tracking-wider text-muted-foreground">{branding().name}</p>
        <h1 className="font-serif text-3xl font-bold tracking-tight">{t("Sua conta não tem acesso")}</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {t("Esta conta não faz parte de nenhuma organização. O acesso é só por convite: peça um novo link ao administrador.")}
        </p>
        <form action="/api/auth/signout" method="post">
          <button type="submit" className="rounded-xl border px-4 py-2 text-sm font-medium hover:bg-accent">
            {t("Sair")}
          </button>
        </form>
      </div>
    </main>
  );
}
