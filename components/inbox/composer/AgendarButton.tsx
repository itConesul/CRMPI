"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { useCriarMensagemAgendada } from "@/hooks/inbox/useMensagensAgendadas";
import { useIdioma } from "@/lib/i18n/IdiomaProvider";
import { fusoDoNavegador, instanteDoCampo, minimoDoCampo } from "@/lib/mensagens-agendadas/horario";
import { CalendarPlus } from "@/lib/ui/icons";

interface Props {
  conversationId: string;
  /** O texto já escrito no campo: é ele que será agendado. */
  texto: string;
  disabled?: boolean;
  /** Chamado quando a agendada foi criada: o composer limpa o campo. */
  onAgendada: () => void;
}

/**
 * Agenda o texto do campo para um instante futuro (#71, spec B — RF-11).
 *
 * A tela só escolhe e mostra: quem recusa horário passado, fora da janela do número ou depois do fechamento das
 * 24 h é a rota, e a frase dela chega no toast. O fuso aparece ao lado do campo (RF-11).
 */
export function AgendarButton({ conversationId, texto, disabled, onAgendada }: Props) {
  const t = useT();
  const idioma = useIdioma();
  const [aberto, setAberto] = useState(false);
  const [quando, setQuando] = useState("");
  const criar = useCriarMensagemAgendada(conversationId);
  const instante = instanteDoCampo(quando);

  function confirmar() {
    if (!instante) return;
    criar.mutate(
      { body: texto.trim(), scheduled_for: instante },
      {
        onSuccess: () => {
          setAberto(false);
          setQuando("");
          onAgendada();
        },
      },
    );
  }

  return (
    <>
      <Button
        type="button"
        size="icon"
        variant="outline"
        className="h-9 w-9 shrink-0"
        onClick={() => setAberto(true)}
        disabled={disabled || !texto.trim()}
        aria-label={t("Agendar envio")}
        title={t("Agendar envio")}
      >
        <CalendarPlus size={16} weight="regular" aria-hidden />
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Agendar envio")}</DialogTitle>
            <DialogDescription>
              {t("A mensagem sai no horário escolhido, mesmo com o navegador fechado.")}
            </DialogDescription>
          </DialogHeader>
          <p className="line-clamp-3 rounded-xl bg-muted/60 px-3 py-2 text-sm text-muted-foreground">{texto.trim()}</p>
          <div className="space-y-1.5">
            <Label htmlFor="agendar-quando">{t("Data e hora")}</Label>
            <Input
              id="agendar-quando"
              type="datetime-local"
              value={quando}
              min={minimoDoCampo(new Date())}
              onChange={(e) => setQuando(e.target.value)}
            />
            <p className="text-xs text-muted-foreground" data-testid="agendar-fuso">
              {t("Fuso")}: {fusoDoNavegador(new Date(), idioma)}
            </p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAberto(false)}>
              {t("Cancelar")}
            </Button>
            <Button type="button" onClick={confirmar} disabled={!instante || criar.isPending}>
              {t("Agendar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
