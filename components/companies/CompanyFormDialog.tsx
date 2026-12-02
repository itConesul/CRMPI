"use client";
import { temEndereco } from "@/lib/enderecos/formulario";
import { BlocoRecolhivel } from "@/components/companies/BlocoRecolhivel";
import { useState } from "react";
import { toast } from "sonner";
import { useT } from "@/hooks/i18n/useT";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AddressFields } from "@/components/companies/AddressFields";
import { useCreateCompany, useUpdateCompany } from "@/hooks/companies/useCompanies";
import { companyCreateSchema } from "@/lib/schemas/companies";
import { LIMITES_DAS_INSCRICOES } from "@/lib/schemas/endereco";
import {
  enderecoParaCorpo,
  enderecoParaFormulario,
  type CampoDeEndereco,
} from "@/lib/enderecos/formulario";
import type { Company } from "@/lib/types/companies";

interface Props {
  /** Ausente = nova empresa. */
  company?: Company;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** Nome já digitado (por exemplo, o termo da busca de quem foi cadastrar a empresa na hora). Só vale na criação. */
  nomeInicial?: string;
  /** Depois de gravar (criar ou editar). */
  onSaved?: (company: Company) => void;
}

interface Dados {
  name: string;
  legal_name: string;
  cnpj: string;
  phone: string;
  email: string;
  website: string;
  notes: string;
  state_registration: string;
  municipal_registration: string;
  endereco: Record<CampoDeEndereco, string>;
}

const abrir = (c?: Company): Dados => ({
  name: c?.name ?? "",
  legal_name: c?.legal_name ?? "",
  cnpj: c?.cnpj ?? "",
  phone: c?.phone ?? "",
  email: c?.email ?? "",
  website: c?.website ?? "",
  notes: c?.notes ?? "",
  state_registration: c?.state_registration ?? "",
  municipal_registration: c?.municipal_registration ?? "",
  endereco: enderecoParaFormulario(c ?? {}),
});

const SIMPLES = [
  "legal_name",
  "cnpj",
  "phone",
  "email",
  "website",
  "notes",
  "state_registration",
  "municipal_registration",
] as const;

/**
 * O diálogo só monta o formulário enquanto está aberto: o estado nasce do que a empresa tem naquele momento, e
 * fechar descarta o resto. Sem efeito para "resetar" ao abrir.
 */
export function CompanyFormDialog({ company, open, onOpenChange, onSaved, nomeInicial }: Props) {
  const t = useT();
  const editando = Boolean(company);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editando ? t("Editar empresa") : t("Nova empresa")}</DialogTitle>
          <DialogDescription>
            {t("Só o nome é obrigatório. O resto pode ser preenchido depois.")}
          </DialogDescription>
        </DialogHeader>
        <Formulario
          company={company}
          nomeInicial={nomeInicial}
          onSaved={onSaved}
          fechar={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function Formulario({
  company,
  nomeInicial,
  onSaved,
  fechar,
}: Pick<Props, "company" | "nomeInicial" | "onSaved"> & { fechar: () => void }) {
  const t = useT();
  const editando = Boolean(company);
  const criar = useCreateCompany();
  const editar = useUpdateCompany(company?.id ?? "");
  const gravando = criar.isPending || editar.isPending;
  const [dados, setDados] = useState<Dados>(() => ({
    ...abrir(company),
    ...(company || !nomeInicial ? {} : { name: nomeInicial }),
  }));
  const [erro, setErro] = useState<string | null>(null);

  const campo = <K extends keyof Dados>(k: K, v: Dados[K]) => setDados((d) => ({ ...d, [k]: v }));

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    // O diálogo abre DENTRO do diálogo de contato (cadastro na hora): o submit sobe pela árvore do React, atravessando o portal,
    // e enviaria o formulário do contato junto.
    e.stopPropagation();
    setErro(null);
    // Na edição, o campo apagado vai como null (limpa); na criação, o vazio fica de fora.
    const corpo: Record<string, unknown> = { name: dados.name.trim() };
    for (const k of SIMPLES) {
      const v = dados[k].trim();
      if (v) corpo[k] = v;
      else if (editando) corpo[k] = null;
    }
    Object.assign(corpo, enderecoParaCorpo(dados.endereco, editando ? "editar" : "criar"));

    const valido = companyCreateSchema.safeParse(corpo);
    if (!valido.success) {
      setErro(t(valido.error.issues[0]?.message ?? "Dados inválidos"));
      return;
    }
    try {
      const salva = editando
        ? await editar.mutateAsync(valido.data)
        : await criar.mutateAsync(valido.data);
      toast.success(editando ? t("Empresa atualizada") : t("Empresa criada"));
      onSaved?.(salva);
      fechar();
    } catch {
      // O hook já mostrou o erro (CNPJ repetido diz qual empresa usa).
    }
  }

  return (
    <form onSubmit={enviar} className="space-y-4">
      <div className="space-y-1">
        <Label htmlFor="emp-name">{t("Nome")}</Label>
        <Input
          id="emp-name"
          value={dados.name}
          onChange={(e) => campo("name", e.target.value)}
          maxLength={200}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="emp-legal">{t("Razão social")}</Label>
          <Input
            id="emp-legal"
            value={dados.legal_name}
            onChange={(e) => campo("legal_name", e.target.value)}
            maxLength={200}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="emp-cnpj">CNPJ</Label>
          <Input
            id="emp-cnpj"
            value={dados.cnpj}
            onChange={(e) => campo("cnpj", e.target.value)}
            placeholder="00.000.000/0000-00"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="emp-phone">{t("Telefone")}</Label>
          <Input
            id="emp-phone"
            value={dados.phone}
            onChange={(e) => campo("phone", e.target.value)}
            maxLength={40}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="emp-email">Email</Label>
          <Input
            id="emp-email"
            value={dados.email}
            onChange={(e) => campo("email", e.target.value)}
            maxLength={200}
          />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor="emp-site">Site</Label>
          <Input
            id="emp-site"
            value={dados.website}
            onChange={(e) => campo("website", e.target.value)}
            maxLength={300}
          />
        </div>
      </div>

      <BlocoRecolhivel titulo={t("Endereço")} preenchido={temEndereco(company ?? {})}>
        <AddressFields
          prefixo="emp"
          valores={dados.endereco}
          onChange={(c, v) => setDados((d) => ({ ...d, endereco: { ...d.endereco, [c]: v } }))}
        />
      </BlocoRecolhivel>

      <BlocoRecolhivel titulo={t("Inscrições")} preenchido={Boolean(company?.state_registration || company?.municipal_registration)}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="emp-ie">{t("Inscrição estadual")}</Label>
            <Input
              id="emp-ie"
              value={dados.state_registration}
              maxLength={LIMITES_DAS_INSCRICOES.state_registration}
              onChange={(e) => campo("state_registration", e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="emp-im">{t("Inscrição municipal")}</Label>
            <Input
              id="emp-im"
              value={dados.municipal_registration}
              maxLength={LIMITES_DAS_INSCRICOES.municipal_registration}
              onChange={(e) => campo("municipal_registration", e.target.value)}
            />
          </div>
        </div>
      </BlocoRecolhivel>

      <div className="space-y-1">
        <Label htmlFor="emp-notes">{t("Observações")}</Label>
        <Textarea
          id="emp-notes"
          value={dados.notes}
          onChange={(e) => campo("notes", e.target.value)}
          maxLength={4000}
          rows={3}
        />
      </div>

      {erro && (
        <p role="alert" className="text-sm text-error-fg">
          {erro}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={fechar} disabled={gravando}>
          {t("Cancelar")}
        </Button>
        <Button type="submit" disabled={gravando}>
          {gravando ? t("Salvando…") : editando ? t("Salvar") : t("Criar empresa")}
        </Button>
      </DialogFooter>
    </form>
  );
}
