"use client";
import { useState } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import { entrarNaUnidade } from "@/app/actions/admin/entrarNaUnidade";
import { useOrganizationTransition } from "@/components/shell/OrganizationTransitionProvider";
import { useT } from "@/hooks/i18n/useT";

/**
 * Entra direto na unidade de negócio (organização) a partir da lista de gestão. O administrador da plataforma entra em qualquer
 * unidade ativa: se ainda não participa, o servidor o inclui como administrador dela e registra na auditoria
 * (`app/actions/admin/entrarNaUnidade.ts`, onde tudo é conferido).
 */
export function EntrarNaUnidade({ orgId }: { orgId: string }) {
  const t = useT();
  const transition = useOrganizationTransition();
  const [pendente, setPendente] = useState(false);

  const entrar = async () => {
    flushSync(() => { setPendente(true); transition.begin(t("Carregando organização…")); });
    try {
      const r = await entrarNaUnidade(orgId);
      if (!r.ok) {
        transition.cancel();
        setPendente(false);
        toast.error(r.error === "forbidden" || r.error === "inactive_organization"
          ? t("Não foi possível entrar. A unidade de negócio precisa estar ativa, e o seu acesso de administrador, completo.")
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
