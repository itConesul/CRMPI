"use client";
import { useState } from "react";
import { toast } from "sonner";

import { CpfEmUso } from "@/components/contacts/CpfEmUso";
import { CpfInput } from "@/components/contacts/CpfInput";
import { RevealCpfDialog } from "@/components/contacts/RevealCpfDialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useUpdateContact } from "@/hooks/contacts/useUpdateContact";
import { useT } from "@/hooks/i18n/useT";
import { ehCpfEmUso } from "@/lib/contacts/cpf-formato";
import { podeNoCpf } from "@/lib/contacts/cpf-papeis";
import { isValidCpf } from "@/lib/schemas/contacts";

interface Props {
  contactId: string;
  cpfAvailable: boolean;
  cpfMasked: string | null;
  cpfUnreadable?: boolean;
  papel: string | null | undefined;
  /** Contato anonimizado ou sessão de suporte somente-leitura: só leitura. */
  somenteLeitura: boolean;
}

/**
 * O CPF na ficha: máscara para quem pode vê-la, revelação com motivo, e edição pela matriz de papéis
 * (`lib/contacts/cpf-papeis.ts`). A tela só ESPELHA a regra: quem decide é o servidor.
 */
export function CpfDoContato({ contactId, cpfAvailable, cpfMasked, cpfUnreadable, papel, somenteLeitura }: Props) {
  const t = useT();
  const update = useUpdateContact(contactId);
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [emUso, setEmUso] = useState<{ outroId: string | null } | null>(null);
  const [revelando, setRevelando] = useState(false);
  const [removendo, setRemovendo] = useState(false);

  const podeInformar = !somenteLeitura && !cpfAvailable && podeNoCpf(papel, "informar");
  const podeTrocar = !somenteLeitura && cpfAvailable && podeNoCpf(papel, "trocar");
  const podeApagar = !somenteLeitura && cpfAvailable && podeNoCpf(papel, "apagar");
  const podeRevelar = !somenteLeitura && cpfAvailable && !cpfUnreadable && podeNoCpf(papel, "revelar");

  function abrirEdicao() {
    setValor("");
    setErro(null);
    setEmUso(null);
    setEditando(true);
  }

  async function salvar() {
    setErro(null);
    setEmUso(null);
    if (!isValidCpf(valor)) {
      setErro(t("CPF inválido"));
      return;
    }
    try {
      await update.mutateAsync({ cpf: valor });
      toast.success(t("CPF salvo"));
      setEditando(false);
    } catch (err) {
      if (ehCpfEmUso(err)) setEmUso({ outroId: err.details?.contact_id ?? null });
    }
  }

  async function remover() {
    setRemovendo(false);
    try {
      await update.mutateAsync({ cpf: null });
      toast.success(t("CPF removido"));
    } catch {
      /* showApiError já falou */
    }
  }

  return (
    <div data-testid="cpf-do-contato">
      {editando ? (
        <div className="mt-1 space-y-2">
          <CpfInput
            aria-label="CPF"
            data-testid="cpf-campo"
            value={valor}
            onChange={setValor}
            onBlur={() => setErro(valor && !isValidCpf(valor) ? t("CPF inválido") : null)}
            aria-invalid={erro ? true : undefined}
          />
          {erro && <p className="text-sm text-error-fg">{erro}</p>}
          {emUso && <CpfEmUso
              outroId={emUso.outroId}
              atualId={contactId}
              papel={papel}
              onJuntado={() => {
                setEmUso(null);
                setEditando(false);
                setValor("");
              }}
            />}
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void salvar()} disabled={update.isPending}>
              {update.isPending ? t("Salvando…") : t("Salvar CPF")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditando(false)} disabled={update.isPending}>
              {t("Cancelar")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {!cpfAvailable ? (
            <span>—</span>
          ) : cpfUnreadable ? (
            <span className="text-warning-fg">{t("CPF guardado não pôde ser aberto. Informe de novo.")}</span>
          ) : cpfMasked ? (
            <span data-testid="cpf-mascarado" className="font-mono">
              {cpfMasked}
            </span>
          ) : (
            <span data-testid="cpf-informado">{t("Informado")}</span>
          )}
          {podeRevelar && (
            <Button size="sm" variant="outline" onClick={() => setRevelando(true)}>
              {t("Mostrar")}
            </Button>
          )}
          {(podeInformar || podeTrocar) && (
            <Button size="sm" variant="outline" onClick={abrirEdicao}>
              {podeInformar ? t("Informar CPF") : t("Trocar")}
            </Button>
          )}
          {podeApagar && (
            <Button size="sm" variant="ghost" onClick={() => setRemovendo(true)}>
              {t("Remover")}
            </Button>
          )}
        </div>
      )}
      {revelando && <RevealCpfDialog contactId={contactId} onClose={() => setRevelando(false)} />}
      <AlertDialog open={removendo} onOpenChange={setRemovendo}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Remover o CPF deste contato?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("O CPF é apagado do cadastro. A remoção fica registrada na auditoria.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
            <Button variant="destructive" onClick={() => void remover()}>
              {t("Remover CPF")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
