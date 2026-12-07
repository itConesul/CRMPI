"use client";

import { useId } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

interface Setor { id: string; name: string }

/**
 * Departamento do número (spec 263, PR2 / #135). Vale para as conversas que NASCEREM depois; as que já existem não
 * mudam. Só `admin` grava (a rota recusa os demais); a lista de setores é de leitura para qualquer membro.
 */
export function ChannelDepartment({ channelId, departmentId }: { channelId: string; departmentId: string | null | undefined }) {
  const t = useT();
  const id = useId();
  const qc = useQueryClient();
  const setores = useQuery({
    queryKey: ["departments", "lista-para-canal"],
    queryFn: async () => (await apiClient.get<{ data: Setor[] }>("/api/v1/departments")).data,
  });
  const salvar = useMutation({
    mutationFn: (department_id: string | null) =>
      apiClient.patch(`/api/v1/channel-sessions/${channelId}`, { department_id }),
    onSuccess: async () => {
      toast.success(t("Departamento do número atualizado."));
      await qc.invalidateQueries({ queryKey: ["channel-sessions"] });
    },
    onError: () => toast.error(t("Não foi possível salvar o departamento do número.")),
  });

  return (
    <div className="flex flex-col gap-1" data-testid="departamento-do-canal">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">{t("Departamento do número")}</label>
      <select
        id={id}
        className="h-8 rounded-md border border-border bg-background px-2 text-sm"
        value={departmentId ?? ""}
        // Lista que não carregou: sem ela o select mostraria "Sem departamento" para um número que ESTÁ ligado.
        disabled={salvar.isPending || setores.isLoading || setores.isError}
        onChange={(e) => salvar.mutate(e.target.value === "" ? null : e.target.value)}
      >
        <option value="">{t("Sem departamento")}</option>
        {(Array.isArray(setores.data) ? setores.data : []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      {setores.isError && (
        <p role="alert" className="text-xs text-error-fg">{t("Não foi possível carregar os departamentos. Atualize a página.")}</p>
      )}
      <p className="text-xs text-muted-foreground">{t("Valerá para as conversas novas deste número. As conversas que já existem não mudam.")}</p>
    </div>
  );
}
