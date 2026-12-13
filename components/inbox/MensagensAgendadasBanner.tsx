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
      {/* Altura máxima: várias agendadas rolam aqui dentro em vez de espremer a conversa. */}
      <ul className="max-h-28 space-y-1 overflow-y-auto">
        {pendentes.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:flex-nowrap">
            <span className="shrink-0 font-medium">{horaComFuso(m.scheduled_for, idioma)}</span>
            {/* Em tela estreita o texto desce para a linha de baixo: a data com fuso já ocupa quase tudo. */}
            <span className="order-last min-w-0 basis-full truncate text-muted-foreground sm:order-none sm:basis-auto sm:flex-1">
              {m.body}
            </span>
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
