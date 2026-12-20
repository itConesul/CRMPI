import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";

import { CentralDeGestaoClient } from "./_central";

export const dynamic = "force-dynamic";

/**
 * Central de Gestão da unidade de negócio (organização) ativa: os números do período comparados com o anterior, por funil, com
 * filtro por unidade, departamento e pessoa, e as portas para organizar (convites, departamentos, funis e acesso, tarefas).
 * `manager` e acima; o que cada um conta é recortado pela RLS (o gerente de uma unidade vê a unidade dele).
 */
export default async function GestaoPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg || ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) redirect("/app/inbox");
  const t = (texto: string) => traduzir(texto, user.idioma);

  return (
    <div className="flex h-full flex-col gap-6 p-4 sm:p-6">
      <header>
        <h1 className="font-serif text-3xl font-bold tracking-tight">{t("Central de Gestão")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("Como a operação está indo e onde organizar pessoas, departamentos e funis.")}
        </p>
      </header>
      <CentralDeGestaoClient orgId={activeOrg.orgId} isAdmin={activeOrg.role === "admin"} />
    </div>
  );
}
