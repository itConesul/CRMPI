"use client";
import { BlocoRecolhivel } from "@/components/companies/BlocoRecolhivel";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useT } from "@/hooks/i18n/useT";
import { PencilSimple, Trash } from "@/lib/ui/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CompanyFormDialog } from "@/components/companies/CompanyFormDialog";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { useCompany, useDeleteCompany } from "@/hooks/companies/useCompanies";
import { ROLE_RANK } from "@/lib/auth/types";
import { COLUNAS_DO_ENDERECO } from "@/lib/schemas/endereco";
import { ROTULO_DO_CAMPO, temEndereco } from "@/lib/enderecos/formulario";
import { rotuloDoContato } from "@/lib/contacts/rotulo-do-contato";
import { phoneForDisplay } from "@/lib/channels/phone-variants";
import { formatCents } from "@/lib/money";

export function CompanyDetailClient({ companyId }: { companyId: string }) {
  const t = useT();
  const router = useRouter();
  const { user, activeOrg } = useAuth();
  const q = useCompany(companyId);
  const apagar = useDeleteCompany();
  const [editarAberto, setEditarAberto] = useState(false);
  const [apagarAberto, setApagarAberto] = useState(false);

  if (q.isLoading) {
    return (
      <div className="space-y-4 p-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }
  if (q.isError || !q.data) {
    return (
      <div className="p-6">
        <Card className="p-6 text-center text-sm text-error-fg">{t("Erro ao carregar empresa.")}</Card>
      </div>
    );
  }

  const { company, contacts, leads, contacts_count, has_more_contacts, has_more_leads } = q.data;
  const somenteLeitura = user.support?.access_mode === "support_readonly";
  const rank = activeOrg ? ROLE_RANK[activeOrg.role] : 0;
  const podeEditar = rank >= ROLE_RANK.agent && !somenteLeitura;
  const podeApagar = rank >= ROLE_RANK.manager && !somenteLeitura;

  const dados: Array<[string, string | null]> = [
    [t("Razão social"), company.legal_name],
    ["CNPJ", company.cnpj],
    [t("Telefone"), company.phone],
    ["Email", company.email],
    ["Site", company.website],
  ];

  async function confirmarExclusao() {
    try {
      await apagar.mutateAsync(companyId);
      toast.success(t("Empresa excluída"));
      router.push("/app/companies");
    } catch {
      // O hook já mostrou o erro.
    }
  }

  return (
    <div className="space-y-4 p-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <p className="text-sm">
            <Link href="/app/companies" className="text-muted-foreground hover:underline">
              {t("Empresas")}
            </Link>
          </p>
          <h1 className="break-words font-serif text-3xl font-bold tracking-tight">{company.name}</h1>
          <div className="mt-2">
            <Badge variant="neutral">
              {contacts_count} {contacts_count === 1 ? t("contato") : t("contatos")}
            </Badge>
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          {podeEditar && (
            <Button variant="outline" onClick={() => setEditarAberto(true)}>
              <PencilSimple size={16} weight="bold" aria-hidden />
              <span>{t("Editar")}</span>
            </Button>
          )}
          {podeApagar && (
            <Button variant="outline" onClick={() => setApagarAberto(true)}>
              <Trash size={16} weight="bold" aria-hidden />
              <span>{t("Excluir")}</span>
            </Button>
          )}
        </div>
      </header>

      <Card className="p-4">
        <dl className="grid grid-cols-1 gap-4 text-sm md:grid-cols-2">
          {dados.map(([rotulo, valor]) => (
            <div key={rotulo}>
              <dt className="text-xs uppercase text-muted-foreground">{rotulo}</dt>
              <dd className="mt-1 break-words">{valor ?? "—"}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-6">
<BlocoRecolhivel key={String(temEndereco(company))} titulo={t("Endereço")} preenchido={temEndereco(company)}>
          {temEndereco(company) ? (
            <dl className="mt-2 grid grid-cols-1 gap-4 text-sm md:grid-cols-2">
              {COLUNAS_DO_ENDERECO.filter((c) => company[c]).map((c) => (
                <div key={c}>
                  <dt className="text-xs uppercase text-muted-foreground">{t(ROTULO_DO_CAMPO[c])}</dt>
                  <dd className="mt-1">{company[c]}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">{t("Sem endereço cadastrado.")}</p>
          )}
        </BlocoRecolhivel>
</div>
        <div className="mt-3">
          <BlocoRecolhivel
            key={String(Boolean(company.state_registration || company.municipal_registration))}
            titulo={t("Inscrições")}
            preenchido={Boolean(company.state_registration || company.municipal_registration)}
          >
            <dl className="grid grid-cols-1 gap-4 text-sm md:grid-cols-2">
              <div>
                <dt className="text-xs uppercase text-muted-foreground">{t("Inscrição estadual")}</dt>
                <dd className="mt-1">{company.state_registration ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase text-muted-foreground">{t("Inscrição municipal")}</dt>
                <dd className="mt-1">{company.municipal_registration ?? "—"}</dd>
              </div>
            </dl>
          </BlocoRecolhivel>
        </div>
        {company.notes && (
          <section className="mt-6">
            <h2 className="text-sm font-semibold">{t("Observações")}</h2>
            <p className="mt-1 whitespace-pre-wrap text-sm">{company.notes}</p>
          </section>
        )}
      </Card>

      <Card className="p-4">
        <h2 className="text-lg font-semibold">{t("Contatos")}</h2>
        {contacts.length === 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Nenhum contato nesta empresa. Escolha a empresa na edição de um contato.")}
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {contacts.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <Link href={`/app/contacts/${c.id}`} className="font-medium text-primary hover:underline">
                  {rotuloDoContato(c, t)}
                </Link>
                <span className="text-muted-foreground">
                  {[c.email, c.phone_number ? phoneForDisplay(c.phone_number) : null].filter(Boolean).join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        )}
        {has_more_contacts && (
          <p className="mt-2 text-xs text-muted-foreground">{t("Mostrando só os primeiros 200 contatos.")}</p>
        )}
      </Card>

      <Card className="p-4">
        <h2 className="text-lg font-semibold">{t("Negócios")}</h2>
        {leads.length === 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">{t("Nenhum negócio dos contatos desta empresa.")}</p>
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {leads.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <Link href={`/app/leads/${l.id}`} className="font-medium text-primary hover:underline">
                  {l.title}
                </Link>
                <span className="text-muted-foreground">
                  {l.value_cents != null ? formatCents(l.value_cents, l.currency ?? "BRL") : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
        {has_more_leads && <p className="mt-2 text-xs text-muted-foreground">{t("Mostrando só os primeiros 200 negócios.")}</p>}
      </Card>

      <CompanyFormDialog company={company} open={editarAberto} onOpenChange={setEditarAberto} />

      <AlertDialog open={apagarAberto} onOpenChange={setApagarAberto}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Excluir esta empresa?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Os contatos e os negócios continuam; os contatos ficam sem empresa. Não dá para desfazer.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={apagar.isPending}>{t("Cancelar")}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmarExclusao} disabled={apagar.isPending}>
              {apagar.isPending ? t("Excluindo…") : t("Excluir empresa")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
