"use client";
import { BlocoRecolhivel } from "@/components/companies/BlocoRecolhivel";
import { useState } from "react";
import { useForm } from "react-hook-form";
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
import { contactCreateSchema, type ContactCreate } from "@/lib/schemas/contacts";
import { AddressFields } from "@/components/companies/AddressFields";
import { CompanyPicker } from "@/components/companies/CompanyPicker";
import { enderecoParaCorpo, enderecoVazio } from "@/lib/enderecos/formulario";
import { useCreateContact } from "@/hooks/contacts/useCreateContact";
import { CpfEmUso } from "@/components/contacts/CpfEmUso";
import { CpfInput } from "@/components/contacts/CpfInput";
import { ehCpfEmUso } from "@/lib/contacts/cpf-formato";
import { isValidCpf } from "@/lib/schemas/contacts";
import { useActiveOrg } from "@/hooks/auth/AuthProvider";

interface FormShape {
  name?: string;
  email?: string;
  phone_number?: string;
  tagsRaw?: string;
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}

export function NewContactDialog({ open, onOpenChange }: Props) {
  const t = useT();
  const create = useCreateContact();
  const [serverError, setServerError] = useState<string | null>(null);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [endereco, setEndereco] = useState(enderecoVazio);
  const [cpf, setCpf] = useState("");
  const [cpfErro, setCpfErro] = useState<string | null>(null);
  const [cpfEmUso, setCpfEmUso] = useState<{ outroId: string | null } | null>(null);
  const org = useActiveOrg();

  const form = useForm<FormShape>({
    defaultValues: { name: "", email: "", phone_number: "", tagsRaw: "" },
  });

  async function onSubmit(values: FormShape) {
    setServerError(null);
    setCpfEmUso(null);
    if (cpf.trim() && !isValidCpf(cpf)) {
      setCpfErro(t("CPF inválido"));
      return;
    }
    const tags = (values.tagsRaw ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const payload: Record<string, unknown> = { source: "manual" };
    if (values.name?.trim()) payload.name = values.name.trim();
    if (values.email?.trim()) payload.email = values.email.trim();
    if (values.phone_number?.trim()) payload.phone_number = values.phone_number.trim();
    if (cpf.trim()) payload.cpf = cpf.trim();
    if (tags.length) payload.tags = tags;
    if (companyId) payload.company_id = companyId;
    Object.assign(payload, enderecoParaCorpo(endereco, "criar"));

    const parsed = contactCreateSchema.safeParse(payload);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      setServerError(first?.message ?? t("Dados inválidos"));
      return;
    }

    try {
      await create.mutateAsync(parsed.data as ContactCreate);
      toast.success(t("Contato criado"));
      form.reset();
      setCpf("");
      setCpfErro(null);
      setCompanyId(null);
      setEndereco(enderecoVazio());
      onOpenChange(false);
    } catch (err) {
      // `cpf_in_use` tem aviso próprio (abaixo do campo); os demais erros já foram para o toast do hook.
      if (ehCpfEmUso(err)) setCpfEmUso({ outroId: err.details?.contact_id ?? null });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("Novo contato")}</DialogTitle>
          <DialogDescription>
            {t("Preencha pelo menos um identificador (email ou telefone).")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">{t("Nome")}</Label>
            <Input id="name" {...form.register("name")} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" {...form.register("email")} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="phone_number">{t("Telefone (E.164)")}</Label>
            <Input
              id="phone_number"
              placeholder="+5511999998888"
              {...form.register("phone_number")}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cpf">{t("CPF (opcional)")}</Label>
            <CpfInput
              id="cpf"
              value={cpf}
              onChange={(v) => {
                setCpf(v);
                setCpfEmUso(null);
              }}
              onBlur={() => setCpfErro(cpf && !isValidCpf(cpf) ? t("CPF inválido") : null)}
              aria-invalid={cpfErro ? true : undefined}
            />
            {cpfErro && <p className="text-sm text-error-fg">{cpfErro}</p>}
            {cpfEmUso && <CpfEmUso outroId={cpfEmUso.outroId} atualId={null} papel={org?.role} />}
          </div>
          <div className="space-y-2">
            <Label htmlFor="tagsRaw">{t("Tags (separadas por vírgula)")}</Label>
            <Input id="tagsRaw" placeholder="vip, recompra" {...form.register("tagsRaw")} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="nc-company">{t("Empresa")}</Label>
            <CompanyPicker id="nc-company" value={companyId} onChange={setCompanyId} />
          </div>
          <BlocoRecolhivel titulo={t("Endereço")} preenchido={false}>
            <AddressFields
              prefixo="nc"
              valores={endereco}
              onChange={(c, v) => setEndereco((e) => ({ ...e, [c]: v }))}
            />
          </BlocoRecolhivel>
          {serverError && (
            <p className="text-sm text-error-fg">{serverError}</p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={create.isPending}
            >
              {t("Cancelar")}
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? t("Criando…") : t("Criar contato")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
