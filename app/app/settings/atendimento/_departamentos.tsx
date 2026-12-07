"use client";
/**
 * A seção DEPARTAMENTOS da tela de atendimento (PRD-01 / #67, T6).
 *
 * O `admin` cria, renomeia, apaga e move conversas; o `manager` lê os setores e define quem atende em cada um
 * (decisão A). A tela espelha as rotas: o que o papel não pode fazer não aparece.
 *
 * O interruptor do isolamento (T6b, `_isolamento.tsx`) fica aqui, só para o `admin`, e a cópia diz em que estado está:
 * quem cadastra setores não pode sair achando que um deles já esconde conversa do outro.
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
import { useTeamMembers } from "@/hooks/team/useTeamMembers";
import { apiClient } from "@/lib/api/client";

import { InterruptorDeIsolamento } from "./_isolamento";
import { useUnidades, type Unidade } from "./_unidades";

interface Setor {
  id: string;
  name: string;
  /** Unidade do setor (spec 263). `null`/ausente = sem unidade. */
  unit_id?: string | null;
}

const CHAVE = ["departamentos"] as const;
const SEM_SETOR = "sem_setor";

type Executar = (acao: () => Promise<unknown>, sucesso: string, depois?: () => void) => void;

/** Roda uma escrita, avisa o resultado e relê a lista e as contagens (que vêm do servidor). */
function useExecutar(): { executar: Executar; ocupado: boolean } {
  const t = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [ocupado, startTransition] = useTransition();
  const executar: Executar = (acao, sucesso, depois) => {
    startTransition(async () => {
      try {
        await acao();
        await queryClient.invalidateQueries({ queryKey: CHAVE });
        router.refresh();
        depois?.();
        toast.success(t(sucesso));
      } catch (err) {
        toast.error(err instanceof Error ? t(err.message) : t("Não consegui salvar."));
      }
    });
  };
  return { executar, ocupado };
}

export function DepartamentosSecao({
  podeAdministrar,
  conversasPorSetor,
  isolamentoLigado = false,
  tokensRestritos = null,
}: {
  isolamentoLigado?: boolean;
  tokensRestritos?: number | null;
  /** `admin`: cria, renomeia, apaga e move conversas. */
  podeAdministrar: boolean;
  /** Contagem lida no servidor. Setor ausente = não foi possível contar (a tela mostra "—", nunca 0). */
  conversasPorSetor: Record<string, number>;
}) {
  const t = useT();
  const { executar, ocupado } = useExecutar();
  const [nome, setNome] = useState("");
  const { data, isLoading, isError } = useQuery({
    queryKey: CHAVE,
    queryFn: async () => (await apiClient.get<{ data: Setor[] }>("/api/v1/departments")).data,
  });
  const setores = data ?? [];
  const unidades = useUnidades().data ?? [];

  function criar(e: React.FormEvent) {
    e.preventDefault();
    const name = nome.trim();
    if (!name) return;
    executar(() => apiClient.post("/api/v1/departments", { name }), "Setor criado.", () => setNome(""));
  }

  return (
    <section
      className="flex max-w-3xl flex-col gap-4"
      data-testid="secao-departamentos"
      aria-labelledby="titulo-departamentos"
    >
      <div>
        <h2 id="titulo-departamentos" className="font-serif text-2xl font-bold tracking-tight">
          {t("Departamentos")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {isolamentoLigado
            ? t("Os setores da empresa e quem atende em cada um. O isolamento está ligado: cada atendente vê as conversas dos departamentos dele e as sem departamento.")
            : t("Os setores da empresa e quem atende em cada um. O isolamento por setor ainda não está ligado: criar um setor não esconde conversas de ninguém.")}
        </p>
      </div>

      {podeAdministrar ? <InterruptorDeIsolamento ligado={isolamentoLigado} tokensRestritos={tokensRestritos} /> : null}

      {podeAdministrar ? (
        <form onSubmit={criar} className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="departamento-novo">{t("Nome do novo setor")}</Label>
            <Input
              id="departamento-novo"
              data-testid="departamento-novo"
              maxLength={60}
              value={nome}
              onChange={(e) => setNome(e.target.value)}
            />
          </div>
          <Button type="submit" data-testid="departamento-criar" disabled={ocupado || !nome.trim()}>
            {t("Criar setor")}
          </Button>
        </form>
      ) : null}

      {isLoading ? (
        <p className="text-sm text-muted-foreground">{t("Carregando…")}</p>
      ) : isError ? (
        <p className="text-sm text-destructive" role="alert" data-testid="departamentos-erro">
          {t("Não foi possível ler os setores agora.")}
        </p>
      ) : setores.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="departamentos-vazio">
          {t("Nenhum setor cadastrado.")}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {setores.map((s) => (
            <li key={s.id}>
              <CartaoDoSetor
                setor={s}
                outros={setores.filter((o) => o.id !== s.id)}
                unidades={unidades}
                conversas={conversasPorSetor[s.id]}
                podeAdministrar={podeAdministrar}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CartaoDoSetor({
  setor,
  outros,
  unidades,
  conversas,
  podeAdministrar,
}: {
  setor: Setor;
  outros: Setor[];
  unidades: Unidade[];
  conversas: number | undefined;
  podeAdministrar: boolean;
}) {
  const t = useT();
  const { executar, ocupado } = useExecutar();
  const [painel, setPainel] = useState<"pessoas" | "renomear" | "mover" | "apagar" | null>(null);
  const [nome, setNome] = useState(setor.name);
  const [destino, setDestino] = useState("");
  const base = `/api/v1/departments/${setor.id}`;
  const fechar = () => setPainel(null);
  const alternar = (p: NonNullable<typeof painel>) => {
    setNome(setor.name);
    setDestino("");
    setPainel((atual) => (atual === p ? null : p));
  };

  return (
    <Card className="space-y-3 p-4" data-testid={`departamento-${setor.name}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-medium">{setor.name}</h3>
          <p className="text-xs text-muted-foreground">
            {t("Conversas no setor")}: <span data-testid="departamento-conversas">{conversas ?? "—"}</span>
          </p>
          {unidades.length > 0 || setor.unit_id ? (
            <label className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
              {t("Unidade")}
              <select
                className="rounded-md border bg-background px-2 py-1 text-xs text-foreground"
                data-testid="departamento-unidade"
                aria-label={t("Unidade do setor")}
                disabled={!podeAdministrar || ocupado}
                value={setor.unit_id ?? ""}
                onChange={(e) =>
                  executar(
                    () => apiClient.patch(base, { unit_id: e.target.value || null }),
                    "Unidade do setor salva.",
                  )
                }
              >
                <option value="">{t("Sem unidade")}</option>
                {unidades.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-1">
          <Button type="button" variant="outline" size="sm" onClick={() => alternar("pessoas")}>
            {t("Pessoas")}
          </Button>
          {podeAdministrar ? (
            <>
              <Button type="button" variant="ghost" size="sm" onClick={() => alternar("renomear")}>
                {t("Renomear")}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => alternar("mover")}>
                {t("Mover conversas")}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => alternar("apagar")}>
                {t("Apagar")}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {painel === "pessoas" ? <PessoasDoSetor setorId={setor.id} aoSalvar={fechar} /> : null}

      {painel === "renomear" ? (
        <form
          className="flex flex-wrap items-center gap-2 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            executar(() => apiClient.patch(base, { name: nome.trim() }), "Setor renomeado.", fechar);
          }}
        >
          <Input
            aria-label={t("Novo nome do setor")}
            className="w-64"
            maxLength={60}
            value={nome}
            onChange={(e) => setNome(e.target.value)}
          />
          <Button type="submit" size="sm" disabled={ocupado || !nome.trim() || nome.trim() === setor.name}>
            {t("Salvar nome")}
          </Button>
        </form>
      ) : null}

      {painel === "mover" ? (
        <form
          className="flex flex-wrap items-center gap-2 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!destino) return;
            executar(
              () =>
                apiClient.post(
                  `${base}/reassign`,
                  destino === SEM_SETOR ? { sem_setor: true } : { to_department_id: destino },
                ),
              "Conversas movidas.",
              fechar,
            );
          }}
        >
          <label className="flex items-center gap-2 text-sm">
            {t("Mover todas as conversas para")}
            <select
              className="rounded-md border bg-background px-2 py-1 text-sm"
              data-testid="departamento-destino"
              value={destino}
              onChange={(e) => setDestino(e.target.value)}
            >
              <option value="">{t("Escolha o destino")}</option>
              <option value={SEM_SETOR}>{t("Sem setor")}</option>
              {outros.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" size="sm" disabled={ocupado || !destino}>
            {t("Mover")}
          </Button>
        </form>
      ) : null}

      {painel === "apagar" ? (
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <p className="text-sm">{t("Apagar este setor? Os vínculos das pessoas com ele saem junto.")}</p>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={ocupado}
            data-testid="departamento-confirmar-apagar"
            onClick={() => executar(() => apiClient.delete(base), "Setor apagado.", fechar)}
          >
            {t("Apagar setor")}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={fechar}>
            {t("Cancelar")}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

/**
 * A rota substitui a lista INTEIRA, então o Salvar só existe depois que a equipe E os vínculos atuais chegaram:
 * salvar sobre uma leitura que falhou esvaziaria o setor.
 */
function PessoasDoSetor({ setorId, aoSalvar }: { setorId: string; aoSalvar: () => void }) {
  const t = useT();
  const { executar, ocupado } = useExecutar();
  const equipe = useTeamMembers();
  const vinculos = useQuery({
    queryKey: [...CHAVE, setorId, "pessoas"],
    queryFn: async () =>
      (await apiClient.get<{ data: Array<{ user_id: string }> }>(`/api/v1/departments/${setorId}/members`)).data,
  });
  // `null` = ninguém mexeu ainda; vale o que está gravado.
  const [rascunho, setRascunho] = useState<string[] | null>(null);

  if (equipe.isError || vinculos.isError) {
    return (
      <p className="border-t pt-3 text-sm text-destructive" role="alert">
        {t("Não foi possível ler as pessoas do setor agora.")}
      </p>
    );
  }
  if (!equipe.data || !vinculos.data) {
    return <p className="border-t pt-3 text-sm text-muted-foreground">{t("Carregando…")}</p>;
  }

  const marcados = rascunho ?? vinculos.data.map((v) => v.user_id);

  return (
    <form
      className="flex flex-col gap-2 border-t pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        executar(
          () => apiClient.put(`/api/v1/departments/${setorId}/members`, { user_ids: marcados }),
          "Pessoas do setor salvas.",
          aoSalvar,
        );
      }}
    >
      <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
        {equipe.data.data.map((m) => (
          <li key={m.user_id}>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={marcados.includes(m.user_id)}
                onChange={(e) =>
                  setRascunho(
                    e.target.checked ? [...marcados, m.user_id] : marcados.filter((id) => id !== m.user_id),
                  )
                }
              />
              {m.full_name || m.email || m.user_id}
            </label>
          </li>
        ))}
      </ul>
      <div>
        <Button type="submit" size="sm" disabled={ocupado || rascunho === null}>
          {t("Salvar pessoas")}
        </Button>
      </div>
    </form>
  );
}
