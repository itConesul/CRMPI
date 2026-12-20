"use client";
import { useState } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import { setActiveOrg } from "@/app/actions/shell/setActiveOrg";
import { useOrganizationTransition } from "@/components/shell/OrganizationTransitionProvider";
import { useT } from "@/hooks/i18n/useT";

/**
 * Entra direto na unidade de negócio (organização) a partir da lista de gestão: mesma troca do seletor do topo
 * (`setActiveOrg` confere a participação no servidor). Ser admin da plataforma não dá entrada nos dados de uma organização
 * sem participação nela: sem participação, o servidor recusa e a tela diz por quê. (A área de gestão não tem `AuthProvider`,
 * então a participação é conferida só no servidor, que é onde ela tem de ser conferida de qualquer jeito.)
 */
export function EntrarNaUnidade({ orgId }: { orgId: string }) {
  const t = useT();
  const transition = useOrganizationTransition();
  const [pendente, setPendente] = useState(false);

  const entrar = async () => {
    flushSync(() => { setPendente(true); transition.begin(t("Carregando organização…")); });
    try {
      const r = await setActiveOrg(orgId);
      if (!r.ok) {
        transition.cancel();
        setPendente(false);
        toast.error(r.error === "forbidden"
          ? t("Você não participa desta unidade de negócio. Convide-se como membro para entrar.")
          : t("Não foi possível trocar de organização. Seu acesso pode ter mudado. Tente novamente."));
        return;
      }
      window.location.assign("/app/gestao");
    } catch {
      transition.cancel();
      setPendente(false);
      toast.error(t("Não foi possível trocar de organização. Seu acesso pode ter mudado. Tente novamente."));
    }
  };

  return (
    <button
      type="button"
      onClick={() => { void entrar(); }}
      disabled={pendente}
      data-testid={`entrar-na-unidade-${orgId}`}
      className="text-xs font-medium text-accent hover:underline disabled:opacity-50"
    >
      {t("Entrar")}
    </button>
  );
}
