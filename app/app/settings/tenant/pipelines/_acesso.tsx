"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { useTeamMembers } from "@/hooks/team/useTeamMembers";
import { apiClient } from "@/lib/api/client";

/**
 * "Departamento" e "Quem acessa este funil" (spec 263, PR3). Só GUARDA: nada muda para ninguém até o acesso por unidade
 * ser ligado. `admin` edita; o gerente lê (Q-7). Quem vê o funil é escolha explícita, pessoa a pessoa (D4); só
 * `agent` e `viewer` entram na lista, porque `manager` e `admin` não dependem dela.
 */
export function PipelineAcessoSection({ pipelineId, departmentId, podeEditar }: {
  pipelineId: string;
  departmentId: string | null;
  podeEditar: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [setor, setSetor] = useState<string>(departmentId ?? "");
  // O último valor que o servidor aceitou: se salvar falhar, o seletor volta a ele em vez de mostrar o que não foi gravado.
  const [setorGravado, setSetorGravado] = useState<string>(departmentId ?? "");
  const setores = useQuery({
    queryKey: ["acesso", "setores"],
    queryFn: async () => (await apiClient.get<{ data: Array<{ id: string; name: string }> }>("/api/v1/departments")).data,
  });
  const equipe = useTeamMembers();
  const acesso = useQuery({
    queryKey: ["acesso", "funil", pipelineId],
    queryFn: async () => (await apiClient.get<{ data: { user_ids: string[] } }>(`/api/v1/pipelines/${pipelineId}/access`)).data.user_ids,
  });
  // `edicao` só existe enquanto a pessoa mexe nas caixas; fora disso valem os dados do servidor, que acompanham o refetch
  // (o diálogo do membro invalida a mesma chave). Preencher uma vez e ignorar o refetch deixava "Salvar" desfazer o que
  // foi mudado na outra tela.
  const [edicao, setEdicao] = useState<string[] | null>(null);
  const marcados: string[] | null = edicao ?? acesso.data ?? null;

  const salvarSetor = useMutation({
    mutationFn: (id: string) => apiClient.put(`/api/v1/pipelines/${pipelineId}/department`, { department_id: id === "" ? null : id }),
    onSuccess: (_d, id) => {
      setSetorGravado(id);
      toast.success(t("Departamento do funil atualizado."));
    },
    onError: (e) => {
      setSetor(setorGravado);
      showApiError(e);
    },
  });
  const salvarAcesso = useMutation({
    mutationFn: () => apiClient.put(`/api/v1/pipelines/${pipelineId}/access`, { user_ids: marcados ?? [] }),
    onSuccess: () => {
      setEdicao(null);
      void qc.invalidateQueries({ queryKey: ["acesso", "funil", pipelineId] });
      toast.success(t("Acesso ao funil atualizado."));
    },
    onError: showApiError,
  });

  const pessoas = (equipe.data?.data ?? []).filter((m) => m.role === "agent" || m.role === "viewer");
  const nome = (m: { full_name: string | null; email: string | null; user_id: string }) => m.full_name ?? m.email ?? m.user_id;

  return (
    <section className="space-y-4" data-testid={`acesso-do-funil-${pipelineId}`}>
      <div className="flex flex-col gap-1">
        <label className="block text-sm font-medium" htmlFor={`setor-${pipelineId}`}>{t("Departamento do funil")}</label>
        <select
          id={`setor-${pipelineId}`}
          className="h-8 max-w-xs rounded-md border border-border bg-background px-2 text-sm"
          value={setor}
          disabled={!podeEditar || salvarSetor.isPending}
          onChange={(e) => { setSetor(e.target.value); salvarSetor.mutate(e.target.value); }}
        >
          <option value="">{t("Sem departamento")}</option>
          {(setores.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("Quem acessa este funil")}</legend>
        <p className="text-xs text-muted-foreground">
          {t("Por enquanto isto só guarda a escolha: nada muda para ninguém até o acesso por unidade ser ligado.")}
        </p>
        {pessoas.length === 0 && <p className="text-xs text-muted-foreground">{t("Nenhum atendente na equipe.")}</p>}
        {pessoas.map((m) => (
          <label key={m.user_id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={(marcados ?? []).includes(m.user_id)}
              disabled={!podeEditar || marcados === null}
              onChange={() => setEdicao((l) => {
                const base = l ?? acesso.data ?? [];
                return base.includes(m.user_id) ? base.filter((x) => x !== m.user_id) : [...base, m.user_id];
              })}
            />
            {nome(m)}
          </label>
        ))}
        {podeEditar && (
          <Button size="sm" onClick={() => salvarAcesso.mutate()} disabled={salvarAcesso.isPending || marcados === null}>
            {t("Salvar acesso")}
          </Button>
        )}
      </fieldset>
    </section>
  );
}
