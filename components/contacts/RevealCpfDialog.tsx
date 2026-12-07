"use client";
import { useEffect, useRef, useState } from "react";

import { showApiError } from "@/components/feedback/ApiErrorToast";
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
import { apiClient } from "@/lib/api/client";
import { formatarCpfParaDigitacao } from "@/lib/contacts/cpf-formato";
import { cpfRevealSchema } from "@/lib/schemas/contacts";

/** Quanto tempo o CPF completo fica visível. Depois disso a tela o esquece. */
export const SEGUNDOS_COM_O_CPF_VISIVEL = 30;

/**
 * Revelar o CPF completo: pede o MOTIVO, chama a rota (que audita) e mostra o valor por 30 segundos.
 * O valor vive só no estado deste componente — fechar o diálogo o descarta.
 */
export function RevealCpfDialog({ contactId, onClose }: { contactId: string; onClose: () => void }) {
  const t = useT();
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [cpf, setCpf] = useState<string | null>(null);
  const [restante, setRestante] = useState(SEGUNDOS_COM_O_CPF_VISIVEL);
  const relogio = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (cpf === null) return;
    relogio.current = setInterval(() => {
      setRestante((s) => {
        if (s <= 1) {
          setCpf(null);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => {
      if (relogio.current) clearInterval(relogio.current);
    };
  }, [cpf]);

  async function revelar() {
    setErro(null);
    const parsed = cpfRevealSchema.safeParse({ purpose: motivo });
    if (!parsed.success) {
      setErro(t(parsed.error.issues[0]?.message ?? "Informe o motivo."));
      return;
    }
    setEnviando(true);
    try {
      const r = await apiClient.post<{ data: { cpf: string } }>(`/api/v1/contacts/${contactId}/cpf/reveal`, parsed.data);
      setRestante(SEGUNDOS_COM_O_CPF_VISIVEL);
      setCpf(r.data.cpf);
    } catch (err) {
      showApiError(err);
    } finally {
      setEnviando(false);
    }
  }

  const expirou = cpf === null && restante === 0;

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Mostrar o CPF")}</DialogTitle>
          <DialogDescription>
            {t("O acesso fica registrado na auditoria com o motivo que você escrever.")}
          </DialogDescription>
        </DialogHeader>
        {cpf !== null ? (
          <div className="space-y-2" aria-live="polite">
            <p data-testid="cpf-revelado" className="font-mono text-2xl tracking-wide">
              {formatarCpfParaDigitacao(cpf)}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("Some da tela em")} {restante} s
            </p>
          </div>
        ) : expirou ? (
          <p className="text-sm text-muted-foreground">{t("O CPF foi ocultado. Para ver de novo, peça outra vez.")}</p>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="cpf-motivo">{t("Motivo")}</Label>
            <Input
              id="cpf-motivo"
              value={motivo}
              maxLength={200}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder={t("Ex.: emitir nota fiscal")}
              autoComplete="off"
            />
            {erro && <p className="text-sm text-error-fg">{erro}</p>}
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {cpf !== null ? t("Ocultar") : t("Fechar")}
          </Button>
          {cpf === null && !expirou && (
            <Button onClick={() => void revelar()} disabled={enviando}>
              {enviando ? t("Abrindo…") : t("Mostrar CPF")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
