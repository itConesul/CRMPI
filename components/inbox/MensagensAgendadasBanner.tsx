"use client";

import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { useIdioma } from "@/lib/i18n/IdiomaProvider";
import { useCancelarMensagemAgendada, useMensagensAgendadas } from "@/hooks/inbox/useMensagensAgendadas";
import { horaComFuso } from "@/lib/mensagens-agendadas/horario";
import { CalendarPlus } from "@/lib/ui/icons";

/**
 * As mensagens agendadas e ainda não enviadas desta conversa, com o botão de cancelar (#71, spec B — RF-13).
 *
 * Some sozinho quando não há nenhuma: um aviso permanente sobre "nada" é ruído. Mostra a hora COM o fuso — é o que
 * quem agendou precisa conferir antes de confiar que a mensagem sai quando ele pensa.
 */
export function MensagensAgendadasBanner({ conversationId }: { conversationId: string }) {
  const t = useT();
  const idioma = useIdioma();
  const lista = useMensagensAgendadas(conversationId);
  const cancelar = useCancelarMensagemAgendada(conversationId);
  const pendentes = lista.data ?? [];
  if (pendentes.length === 0) return null;

  return (
    <section
      aria-label={t("Mensagens agendadas")}
      data-testid="mensagens-agendadas"
      className="border-t border-border bg-muted/40 px-3 py-2"
    >
      <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <CalendarPlus size={12} weight="regular" aria-hidden />
        {pendentes.length === 1 ? t("1 mensagem agendada") : `${pendentes.length} ${t("mensagens agendadas")}`}
      </p>
      <ul className="space-y-1">
        {pendentes.map((m) => (
          <li key={m.id} className="flex items-center gap-2 text-xs">
            <span className="shrink-0 font-medium">{horaComFuso(m.scheduled_for, idioma)}</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{m.body}</span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 shrink-0 px-2 text-xs"
              disabled={cancelar.isPending}
              onClick={() => cancelar.mutate(m.id)}
            >
              {t("Cancelar")}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
