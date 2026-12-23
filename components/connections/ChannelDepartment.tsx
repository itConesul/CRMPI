"use client";

import { useId } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

interface Setor { id: string; name: string }
interface Funil { id: string; name: string; department_id?: string | null }

/**
 * Departamento do número (spec 263, PR2 / #135) e funil de entrada dele (PR6 / D9). O departamento vale para as conversas que
 * NASCEREM depois; o funil de entrada, para os leads que nascerem depois (a etapa é a primeira aberta do funil). Só `admin`
 * grava (a rota recusa os demais).
 *
 * Regra do piloto (2026-12-22): o número cai num FUNIL, e o funil já diz o departamento. Por isso o funil de entrada aparece
 * sempre, com todos os funis agrupados por departamento, e escolher um funil grava o departamento dele junto (uma só
 * gravação; a rota confere que os dois combinam). Funil sem departamento não aparece: não pode ser entrada de número.
 */
export function ChannelDepartment({ channelId, departmentId, entryPipelineId }: {
  channelId: string;
  departmentId: string | null | undefined;
  entryPipelineId?: string | null;
}) {
  const t = useT();
  const idSetor = useId();
  const idFunil = useId();
  const qc = useQueryClient();
  const setores = useQuery({
    queryKey: ["departments", "lista-para-canal"],
    queryFn: async () => (await apiClient.get<{ data: Setor[] }>("/api/v1/departments")).data,
  });
  const funis = useQuery({
    queryKey: ["pipelines", "lista-para-canal"],
    queryFn: async () => (await apiClient.get<{ data: Funil[] }>("/api/v1/pipelines")).data,
  });
  const salvar = useMutation({
    mutationFn: (corpo: { department_id?: string | null; entry_pipeline_id?: string | null }) =>
      apiClient.patch(`/api/v1/channel-sessions/${channelId}`, corpo),
    onSuccess: async () => {
      toast.success(t("Departamento do número atualizado."));
      await qc.invalidateQueries({ queryKey: ["channel-sessions"] });
    },
    onError: showApiError,
  });

  const listaDeFunis = Array.isArray(funis.data) ? funis.data : [];
  const listaDeSetores = Array.isArray(setores.data) ? setores.data : [];
  const grupos = listaDeSetores
    .map((s) => ({ setor: s, funis: listaDeFunis.filter((f) => f.department_id === s.id) }))
    .filter((g) => g.funis.length > 0);
  const escolherFunil = (id: string) => {
    if (id === "") return salvar.mutate({ entry_pipeline_id: null });
    const funil = listaDeFunis.find((f) => f.id === id);
    salvar.mutate({ department_id: funil?.department_id ?? null, entry_pipeline_id: id });
  };

  return (
    <div className="flex flex-col gap-2" data-testid="departamento-do-canal">
      <div className="flex flex-col gap-1">
        <label htmlFor={idSetor} className="text-xs font-medium text-muted-foreground">{t("Departamento do número")}</label>
        <select
          id={idSetor}
          className="h-8 rounded-md border border-border bg-background px-2 text-sm"
          value={departmentId ?? ""}
          // Lista que não carregou: sem ela o select mostraria "Sem departamento" para um número que ESTÁ ligado.
          disabled={salvar.isPending || setores.isLoading || setores.isError}
          onChange={(e) => salvar.mutate({ department_id: e.target.value === "" ? null : e.target.value })}
        >
          <option value="">{t("Sem departamento")}</option>
          {(Array.isArray(setores.data) ? setores.data : []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        {setores.isError && (
          <p role="alert" className="text-xs text-error-fg">{t("Não foi possível carregar os departamentos. Atualize a página.")}</p>
        )}
        <p className="text-xs text-muted-foreground">{t("Valerá para as conversas novas deste número. As conversas que já existem não mudam.")}</p>
      </div>
      {(
        <div className="flex flex-col gap-1" data-testid="funil-de-entrada-do-canal">
          <label htmlFor={idFunil} className="text-xs font-medium text-muted-foreground">{t("Funil de entrada")}</label>
          <select
            id={idFunil}
            className="h-8 rounded-md border border-border bg-background px-2 text-sm"
            value={entryPipelineId ?? ""}
            disabled={salvar.isPending || funis.isLoading || setores.isLoading}
            onChange={(e) => escolherFunil(e.target.value)}
          >
            <option value="">{t("Funil padrão da organização")}</option>
            {grupos.map((g) => (
              <optgroup key={g.setor.id} label={g.setor.name}>
                {g.funis.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </optgroup>
            ))}
          </select>
          <p className="text-xs text-muted-foreground">
            {t("Os contatos novos deste número entram neste funil, na primeira etapa aberta. O departamento do número passa a ser o do funil.")}
          </p>
        </div>
      )}
    </div>
  );
}
