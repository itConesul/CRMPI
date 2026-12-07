"use client";
/**
 * A seção UNIDADES da tela de atendimento (spec 263, PR1).
 *
 * A unidade é o nível acima do departamento (ex.: uma empresa do grupo). Só o `admin` cria, renomeia e apaga; o
 * `manager` lê. **Esta entrega não muda quem vê o quê**: a cópia diz isso, para quem cadastra uma unidade não sair
 * achando que ela já separa os dados. Quem liga o departamento à unidade é o seletor "Unidade" de cada setor.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

export interface Unidade {
  id: string;
  name: string;
}

export const CHAVE_UNIDADES = ["unidades"] as const;

/** Lista as unidades da organização. Compartilhada com o seletor de "Unidade" de cada setor. */
export function useUnidades() {
  return useQuery({
    queryKey: CHAVE_UNIDADES,
    queryFn: async () => (await apiClient.get<{ data: Unidade[] }>("/api/v1/units")).data,
  });
}

export function UnidadesSecao({
  podeAdministrar,
  departamentosPorUnidade,
}: {
  /** `admin`: cria, renomeia e apaga. */
  podeAdministrar: boolean;
  /** Quantos setores cada unidade tem, lido no servidor. Unidade ausente = não foi possível contar ("—", nunca 0). */
  departamentosPorUnidade: Record<string, number>;
}) {
  const t = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [ocupado, startTransition] = useTransition();
  const [nome, setNome] = useState("");
  const { data, isLoading, isError } = useUnidades();
  const unidades = data ?? [];

  function executar(acao: () => Promise<unknown>, sucesso: string, depois?: () => void) {
    startTransition(async () => {
      try {
        await acao();
        await queryClient.invalidateQueries({ queryKey: CHAVE_UNIDADES });
        await queryClient.invalidateQueries({ queryKey: ["departamentos"] });
        router.refresh();
        depois?.();
        toast.success(t(sucesso));
      } catch (err) {
        toast.error(err instanceof Error ? t(err.message) : t("Não consegui salvar."));
      }
    });
  }

  function criar(e: React.FormEvent) {
    e.preventDefault();
    const name = nome.trim();
    if (!name) return;
    executar(() => apiClient.post("/api/v1/units", { name }), "Unidade criada.", () => setNome(""));
  }

  return (
    <section className="flex max-w-3xl flex-col gap-4" data-testid="secao-unidades" aria-labelledby="titulo-unidades">
      <div>
        <h2 id="titulo-unidades" className="font-serif text-2xl font-bold tracking-tight">
          {t("Unidades")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t(
            "O nível acima do departamento, como cada empresa do grupo. Por enquanto a unidade só organiza: criar uma unidade não esconde nada de ninguém.",
          )}
        </p>
      </div>

      {podeAdministrar ? (
        <form onSubmit={criar} className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="unidade-nova">{t("Nome da nova unidade")}</Label>
            <Input
              id="unidade-nova"
              data-testid="unidade-nova"
              maxLength={60}
              value={nome}
              onChange={(e) => setNome(e.target.value)}
            />
          </div>
          <Button type="submit" data-testid="unidade-criar" disabled={ocupado || !nome.trim()}>
            {t("Criar unidade")}
          </Button>
        </form>
      ) : null}

      {isLoading ? (
        <p className="text-sm text-muted-foreground">{t("Carregando…")}</p>
      ) : isError ? (
        <p className="text-sm text-destructive" role="alert" data-testid="unidades-erro">
          {t("Não foi possível ler as unidades agora.")}
        </p>
      ) : unidades.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="unidades-vazio">
          {t("Nenhuma unidade cadastrada.")}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {unidades.map((u) => (
            <li key={u.id}>
              <CartaoDaUnidade
                unidade={u}
                departamentos={departamentosPorUnidade[u.id]}
                podeAdministrar={podeAdministrar}
                executar={executar}
                ocupado={ocupado}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CartaoDaUnidade({
  unidade,
  departamentos,
  podeAdministrar,
  executar,
  ocupado,
}: {
  unidade: Unidade;
  departamentos: number | undefined;
  podeAdministrar: boolean;
  executar: (acao: () => Promise<unknown>, sucesso: string, depois?: () => void) => void;
  ocupado: boolean;
}) {
  const t = useT();
  const [painel, setPainel] = useState<"renomear" | "apagar" | null>(null);
  const [nome, setNome] = useState(unidade.name);
  const base = `/api/v1/units/${unidade.id}`;
  const fechar = () => setPainel(null);
  const alternar = (p: NonNullable<typeof painel>) => {
    setNome(unidade.name);
    setPainel((atual) => (atual === p ? null : p));
  };

  return (
    <Card className="space-y-3 p-4" data-testid={`unidade-${unidade.name}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-medium">{unidade.name}</h3>
          <p className="text-xs text-muted-foreground">
            {t("Departamentos na unidade")}: <span data-testid="unidade-departamentos">{departamentos ?? "—"}</span>
          </p>
        </div>
        {podeAdministrar ? (
          <div className="flex flex-wrap gap-1">
            <Button type="button" variant="ghost" size="sm" onClick={() => alternar("renomear")}>
              {t("Renomear")}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => alternar("apagar")}>
              {t("Apagar")}
            </Button>
          </div>
        ) : null}
      </div>

      {painel === "renomear" ? (
        <form
          className="flex flex-wrap items-center gap-2 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            executar(() => apiClient.patch(base, { name: nome.trim() }), "Unidade renomeada.", fechar);
          }}
        >
          <Input
            aria-label={t("Novo nome da unidade")}
            className="w-64"
            maxLength={60}
            value={nome}
            onChange={(e) => setNome(e.target.value)}
          />
          <Button type="submit" size="sm" disabled={ocupado || !nome.trim() || nome.trim() === unidade.name}>
            {t("Salvar nome")}
          </Button>
        </form>
      ) : null}

      {painel === "apagar" ? (
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <p className="text-sm">{t("Apagar esta unidade? Ela precisa estar sem departamentos.")}</p>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={ocupado}
            data-testid="unidade-confirmar-apagar"
            onClick={() => executar(() => apiClient.delete(base), "Unidade apagada.", fechar)}
          >
            {t("Apagar unidade")}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={fechar}>
            {t("Cancelar")}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
