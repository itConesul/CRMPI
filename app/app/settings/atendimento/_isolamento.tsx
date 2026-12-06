"use client";
/**
 * O INTERRUPTOR do isolamento por departamento (PRD-01 / #67, T6b).
 *
 * Só o `admin` o vê, como na rota (`/settings/department-isolation`). Ligar muda o que as pessoas e as integrações
 * enxergam, então pede confirmação e diz antes o que acontece; desligar é um clique.
 */
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

export function InterruptorDeIsolamento({
  ligado,
  tokensRestritos,
}: {
  ligado: boolean;
  /** Tokens de API ativos que passam a ver só parte das conversas. `null` = não foi possível contar. */
  tokensRestritos: number | null;
}) {
  const t = useT();
  const router = useRouter();
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, startTransition] = useTransition();

  function gravar(enabled: boolean) {
    startTransition(async () => {
      try {
        await apiClient.patch("/api/v1/settings/department-isolation", { enabled });
        setConfirmando(false);
        router.refresh();
        toast.success(enabled ? t("Isolamento por departamento ligado.") : t("Isolamento por departamento desligado."));
      } catch (err) {
        toast.error(err instanceof Error ? t(err.message) : t("Não consegui salvar."));
      }
    });
  }

  return (
    <Card className="space-y-3 p-4" data-testid="isolamento">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-medium">{t("Isolamento por departamento")}</h3>
          <p className="text-xs text-muted-foreground" data-testid="isolamento-estado">
            {ligado ? t("Ligado") : t("Desligado")}
          </p>
        </div>
        {ligado ? (
          <Button type="button" variant="outline" size="sm" disabled={ocupado} onClick={() => gravar(false)}>
            {t("Desligar isolamento")}
          </Button>
        ) : (
          <Button type="button" size="sm" disabled={ocupado || confirmando} onClick={() => setConfirmando(true)}>
            {t("Ligar isolamento")}
          </Button>
        )}
      </div>

      {!ligado && confirmando ? (
        <div className="space-y-2 border-t pt-3 text-sm" data-testid="isolamento-confirmacao">
          <p>{t("Ao ligar:")}</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>{t("Atendentes e quem só visualiza deixam de ver as conversas de departamentos em que não estão.")}</li>
            <li>{t("Conversa sem departamento continua visível como hoje. Gerente e administrador veem tudo.")}</li>
            <li>{t("Contatos e negócios continuam visíveis como hoje.")}</li>
            <li data-testid="isolamento-tokens">
              {tokensRestritos === null
                ? t("Não foi possível contar os tokens de API que ficam restritos.")
                : `${tokensRestritos} ${t("token(s) de API ativo(s) passam a ver só as conversas sem departamento ou dos departamentos deles.")}`}
            </li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={ocupado} data-testid="isolamento-confirmar" onClick={() => gravar(true)}>
              {t("Confirmar e ligar")}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmando(false)}>
              {t("Cancelar")}
            </Button>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
