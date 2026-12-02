"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useT } from "@/hooks/i18n/useT";
import { Buildings, MagnifyingGlass, Plus } from "@/lib/ui/icons";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/empty";
import { CompanyFormDialog } from "@/components/companies/CompanyFormDialog";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { useCompanyList } from "@/hooks/companies/useCompanies";
import { ROLE_RANK } from "@/lib/auth/types";
import { enderecoEmUmaLinha } from "@/lib/enderecos/formulario";

export function CompaniesListClient() {
  const t = useT();
  const { user, activeOrg } = useAuth();
  const [entrada, setEntrada] = useState("");
  const [busca, setBusca] = useState("");
  const [criarAberto, setCriarAberto] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setBusca(entrada.trim()), 250);
    return () => clearTimeout(timer);
  }, [entrada]);

  const q = useCompanyList({ search: busca || undefined, limit: 25 });
  const empresas = useMemo(() => q.data?.pages.flatMap((p) => p.data) ?? [], [q.data]);
  const podeEscrever =
    Boolean(activeOrg && ROLE_RANK[activeOrg.role] >= ROLE_RANK.agent) && user.support?.access_mode !== "support_readonly";

  return (
    <div className="space-y-4 p-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <h1 className="font-serif text-3xl font-bold tracking-tight">{t("Empresas")}</h1>
          <p className="text-sm text-muted-foreground">{t("As empresas dos seus contatos: CNPJ, endereço e quem trabalha em cada uma.")}</p>
        </div>
        {podeEscrever && (
          <Button onClick={() => setCriarAberto(true)} className="shrink-0">
            <Plus size={16} weight="bold" aria-hidden />
            <span>{t("Nova empresa")}</span>
          </Button>
        )}
      </header>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-surface p-2">
        <div className="relative w-full sm:w-80">
          <MagnifyingGlass size={16} className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            placeholder={t("Buscar por nome, razão social ou CNPJ…")}
            value={entrada}
            onChange={(e) => setEntrada(e.target.value)}
            className="h-9 w-full pl-8"
          />
        </div>
      </div>

      {q.isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : q.isError ? (
        <Card className="p-6 text-center">
          <p className="text-sm text-error-fg">{t("Erro ao carregar empresas.")}</p>
          <Button size="sm" variant="outline" className="mt-2" onClick={() => q.refetch()}>
            {t("Tentar novamente")}
          </Button>
        </Card>
      ) : empresas.length === 0 ? (
        <Card className="p-2">
          <EmptyState
            icon={Buildings}
            headline={busca ? t("Nenhuma empresa encontrada.") : t("Nenhuma empresa ainda")}
            subcopy={busca ? t("Ajuste a busca.") : t("Cadastre as empresas dos seus contatos para ter CNPJ e endereço num lugar só.")}
            primary={!busca && podeEscrever ? { label: t("Nova empresa"), onClick: () => setCriarAberto(true) } : undefined}
          />
        </Card>
      ) : (
        <>
          <Card className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Empresa")}</TableHead>
                  <TableHead>CNPJ</TableHead>
                  <TableHead>{t("Endereço")}</TableHead>
                  <TableHead className="text-right">{t("Contatos")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {empresas.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      <Link href={`/app/companies/${c.id}`} className="font-medium text-primary hover:underline">
                        {c.name}
                      </Link>
                      {c.legal_name && <div className="text-xs text-muted-foreground">{c.legal_name}</div>}
                    </TableCell>
                    <TableCell>{c.cnpj ?? "—"}</TableCell>
                    <TableCell className="max-w-xs truncate">{enderecoEmUmaLinha(c) || "—"}</TableCell>
                    <TableCell className="text-right">{c.contacts_count}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <div className="flex flex-col items-center gap-2 sm:flex-row sm:justify-between">
            <p className="text-sm text-muted-foreground">
              {empresas.length} {empresas.length === 1 ? t("empresa") : t("empresas")}
              {q.hasNextPage ? ` ${t("carregadas — há mais resultados")}` : ""}
            </p>
            {q.hasNextPage && (
              <Button variant="outline" size="sm" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>
                {q.isFetchingNextPage ? t("Carregando…") : t("Carregar mais")}
              </Button>
            )}
          </div>
        </>
      )}

      <CompanyFormDialog open={criarAberto} onOpenChange={setCriarAberto} />
    </div>
  );
}
