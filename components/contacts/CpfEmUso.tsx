"use client";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useContact } from "@/hooks/contacts/useContact";
import { useMergeContacts } from "@/hooks/contacts/useMergeContacts";
import { useT } from "@/hooks/i18n/useT";
import { roleAtLeast } from "@/lib/auth/types";
import { rotuloDoContato } from "@/lib/contacts/rotulo-do-contato";

/**
 * "Já existe este CPF": o CPF digitado pertence a OUTRO contato da organização. Nunca se grava duplicado;
 * quem pode (`manager`+) oferece juntar os dois, quem não pode é mandado ao gerente.
 *
 * `outroId` é nulo quando quem pediu não enxerga o outro contato (a API não devolve o id).
 * `atualId` é nulo na criação (o contato ainda não existe, então não há o que juntar).
 * `onJuntado` roda quando a fusão conclui e o contato aberto é o que FICOU (se ele foi o absorvido, a
 * página do que ficou é aberta no lugar): quem renderiza fecha o campo e o aviso.
 */
export function CpfEmUso({
  outroId,
  atualId,
  papel,
  onJuntado,
}: {
  outroId: string | null;
  atualId: string | null;
  papel: string | null | undefined;
  onJuntado?: () => void;
}) {
  const t = useT();
  const outro = useContact(outroId ?? "");
  const [juntando, setJuntando] = useState(false);
  const nome = outro.data ? rotuloDoContato(outro.data.data, t) : null;
  const podeJuntar = !!atualId && !!outroId && roleAtLeast(papel, "manager");

  return (
    <div role="alert" data-testid="cpf-em-uso" className="space-y-2 rounded-xl border border-border bg-surface p-3 text-sm">
      <p className="font-medium">{t("Já existe este CPF")}</p>
      <p className="text-muted-foreground">
        {nome
          ? `${t("Ele está no contato")} ${nome}.`
          : t("Ele está em outro contato desta organização.")}
        {" "}
        {podeJuntar
          ? t("Se é a mesma pessoa, junte os dois cadastros.")
          : atualId
            ? t("Se é a mesma pessoa, peça a um gerente para juntar os cadastros.")
            : t("Abra o contato que já existe, ou confira o CPF digitado.")}
      </p>
      <div className="flex flex-wrap gap-2">
        {outroId && (
          <Button asChild variant="outline" size="sm">
            <Link href={`/app/contacts/${outroId}`}>{t("Abrir o contato")}</Link>
          </Button>
        )}
        {podeJuntar && (
          <Button size="sm" onClick={() => setJuntando(true)}>
            {t("Juntar os dois")}
          </Button>
        )}
      </div>
      {podeJuntar && juntando && atualId && outroId && (
        <JuntarPorCpfDialog
          atualId={atualId}
          outroId={outroId}
          onClose={() => setJuntando(false)}
          onJuntado={onJuntado}
        />
      )}
    </div>
  );
}

function JuntarPorCpfDialog({
  atualId,
  outroId,
  onClose,
  onJuntado,
}: {
  atualId: string;
  outroId: string;
  onClose: () => void;
  onJuntado?: () => void;
}) {
  const t = useT();
  const merge = useMergeContacts();
  const atual = useContact(atualId);
  const outro = useContact(outroId);
  // Por padrão fica o que JÁ TEM o CPF: é o cadastro que o resto do sistema já reconhece por ele.
  const [fica, setFica] = useState<string>(outroId);
  const nomeAtual = atual.data ? rotuloDoContato(atual.data.data, t) : "…";
  const nomeOutro = outro.data ? rotuloDoContato(outro.data.data, t) : "…";
  const absorvido = fica === outroId ? atualId : outroId;
  // O contato aberto já tem CPF (o que a pessoa tentou trocar): a fusão NÃO o substitui. A cópia só
  // existe quando quem fica não tem CPF; prometê-la com CPF já gravado enganaria quem confirma.
  const atualCarregado = !!atual.data;
  const atualTemCpf = !!atual.data?.data.cpf_available;
  const atualMascara = atual.data?.data.cpf_masked ?? null;

  async function juntar() {
    try {
      const pedirCopia = fica === atualId && !atualTemCpf;
      const res = await merge.mutateAsync({
        primary_contact_id: fica,
        secondary_contact_ids: [absorvido],
        // Quem fica sem CPF recebe o do absorvido: foi por causa do CPF que se chegou aqui.
        ...(pedirCopia ? { copy_cpf_from_contact_id: outroId } : {}),
      });
      if (pedirCopia && res.data.cpf?.copiado === false) {
        // A fusão gravou e a cópia não: dizer "juntados" sem ressalva deixaria o CPF só na lápide.
        toast.warning(t("Contatos juntados, mas o CPF não foi copiado. Informe o CPF neste contato."));
      } else {
        toast.success(t("Contatos juntados."));
      }
      onClose();
      // O contato aberto pode ter sido o absorvido; a página do que ficou é a que vale.
      if (fica !== atualId) window.location.assign(`/app/contacts/${fica}`);
      else onJuntado?.();
    } catch {
      /* showApiError já falou */
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Juntar estes cadastros?")}</DialogTitle>
          <DialogDescription>
            {t("Escolha qual cadastro fica. O outro é absorvido e não há como desfazer.")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {[
            { id: outroId, nome: nomeOutro, nota: t("Já tem este CPF") },
            { id: atualId, nome: nomeAtual, nota: t("Contato que você está editando") },
          ].map((c) => (
            <label
              key={c.id}
              className="flex cursor-pointer items-start gap-2 rounded-xl border border-border p-3 text-sm"
            >
              <input type="radio" name="fica" className="mt-1" checked={fica === c.id} onChange={() => setFica(c.id)} />
              <span>
                <span className="block font-medium">{c.nome}</span>
                <span className="block text-muted-foreground">{c.nota}</span>
              </span>
            </label>
          ))}
        </div>
        {atualCarregado && fica === atualId && (
          <p className="text-xs text-muted-foreground" data-testid="cpf-fusao-aviso">
            {atualTemCpf
              ? `${t("Este cadastro continua com o CPF")}${atualMascara ? ` ${atualMascara}` : ""}. ${t("O CPF do outro cadastro não é copiado.")}`
              : t("O CPF do outro cadastro será copiado para este.")}
          </p>
        )}
        {atualCarregado && fica === outroId && atualTemCpf && (
          <p className="text-xs text-muted-foreground" data-testid="cpf-fusao-aviso">
            {t("O CPF deste cadastro não passa para o que fica.")}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={merge.isPending}>
            {t("Cancelar")}
          </Button>
          <Button variant="destructive" onClick={() => void juntar()} disabled={merge.isPending || !atualCarregado}>
            {merge.isPending ? t("Juntando…") : t("Juntar contatos")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
