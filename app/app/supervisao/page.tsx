import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";

import { PainelDeSupervisaoClient } from "./_painel";

export const dynamic = "force-dynamic";

/**
 * Painel de supervisão (spec 72b, T2). `manager` e acima (Q-1); quem tem papel
 * menor volta para a caixa de entrada (RF-01). A rota faz a mesma checagem: o
 * redirect daqui é só para a pessoa não ver uma tela que responderia 403.
 */
export default async function SupervisaoPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg || ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) redirect("/app/inbox");
  const t = (texto: string) => traduzir(texto, user.idioma);

  return (
    <div className="flex h-full flex-col gap-6 p-4 sm:p-6">
      <header>
        <h1 className="font-serif text-3xl font-bold tracking-tight">{t("Supervisão")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("O atendimento agora: quem espera, quem está sendo atendido e quem está online.")}
        </p>
      </header>

      <PainelDeSupervisaoClient orgId={activeOrg.orgId} />
    </div>
  );
}
