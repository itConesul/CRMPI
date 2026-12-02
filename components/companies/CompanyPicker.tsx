"use client";
import { useEffect, useState } from "react";
import { useT } from "@/hooks/i18n/useT";
import { Buildings, MagnifyingGlass, Plus, X } from "@/lib/ui/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CompanyFormDialog } from "@/components/companies/CompanyFormDialog";
import { useCompany, useCompanyList } from "@/hooks/companies/useCompanies";

interface Props {
  id: string;
  /** `company_id` escolhido; `null` = sem empresa. */
  value: string | null;
  onChange: (companyId: string | null) => void;
  disabled?: boolean;
}

/** Escolhe a empresa do contato entre as da organização, buscando por nome ou CNPJ. */
export function CompanyPicker({ id, value, onChange, disabled }: Props) {
  const t = useT();
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [termo, setTermo] = useState("");
  const [cadastrando, setCadastrando] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setTermo(busca.trim()), 250);
    return () => clearTimeout(timer);
  }, [busca]);

  const atual = useCompany(value);
  const lista = useCompanyList({ search: termo || undefined, limit: 10 });
  const opcoes = lista.data?.pages.flatMap((p) => p.data) ?? [];
  const nomeAtual = value ? (atual.data?.company.name ?? "…") : null;

  return (
    <div className="flex items-center gap-2">
      <Popover open={aberto} onOpenChange={setAberto}>
        <PopoverTrigger asChild>
          {/* O nome acessível diz o rótulo E a empresa escolhida: com só o <label for>, o leitor de tela anunciava "Empresa" sem dizer qual. */}
          <Button
            id={id}
            type="button"
            variant="outline"
            className="min-w-0 flex-1 justify-start"
            disabled={disabled}
            aria-label={`${t("Empresa")}: ${nomeAtual ?? t("Sem empresa")}`}
          >
            <Buildings size={16} aria-hidden />
            <span className="truncate">{nomeAtual ?? t("Sem empresa")}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 space-y-2 p-2">
          <div className="relative">
            <MagnifyingGlass size={16} className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              autoFocus
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder={t("Buscar por nome ou CNPJ…")}
              className="h-9 pl-8"
            />
          </div>
          <ul className="max-h-56 space-y-0.5 overflow-y-auto" aria-label={t("Empresas")}>
            {opcoes.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
                  onClick={() => {
                    onChange(c.id);
                    setAberto(false);
                  }}
                >
                  <span className="block truncate">{c.name}</span>
                  {c.cnpj && <span className="block text-xs text-muted-foreground">{c.cnpj}</span>}
                </button>
              </li>
            ))}
            {!lista.isLoading && opcoes.length === 0 && (
              <li className="px-2 py-3 text-sm text-muted-foreground">{t("Nenhuma empresa encontrada.")}</li>
            )}
          </ul>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-full justify-start"
            onClick={() => {
              setAberto(false);
              setCadastrando(true);
            }}
          >
            <Plus size={16} aria-hidden />
            <span>{t("Cadastrar nova empresa")}</span>
          </Button>
        </PopoverContent>
      </Popover>
      <CompanyFormDialog
        open={cadastrando}
        onOpenChange={setCadastrando}
        nomeInicial={busca.trim()}
        onSaved={(nova) => onChange(nova.id)}
      />
      {value && (
        <Button type="button" variant="ghost" size="icon" aria-label={t("Tirar a empresa")} onClick={() => onChange(null)} disabled={disabled}>
          <X size={16} aria-hidden />
        </Button>
      )}
    </div>
  );
}
