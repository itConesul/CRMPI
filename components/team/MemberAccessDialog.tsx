"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/hooks/i18n/useT";
import type { TeamMember } from "@/hooks/team/useTeamMembers";
import { apiClient } from "@/lib/api/client";

interface Item { id: string; name: string }

/**
 * "Funis liberados" e "Unidades que gerencia" de uma pessoa (spec 263, PR3). Só GUARDA: nada muda para ninguém até o
 * interruptor de unidades ser ligado (PR4b/PR8). O alcance de funil vale para `agent` e `viewer` (D4/Q-5); as unidades,
 * para `manager` (D5). A escrita é do `admin` — quem abre este diálogo.
 */
export function MemberAccessDialog({ member, onClose }: { member: TeamMember; onClose: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const nome = member.full_name ?? member.email ?? t("membro");
  const ehGerente = member.role === "manager";
  const ehOperador = member.role === "agent" || member.role === "viewer";

  const funis = useQuery({
    queryKey: ["acesso", "funis"],
    queryFn: async () => (await apiClient.get<{ data: Item[] }>("/api/v1/pipelines")).data,
  });
  const unidades = useQuery({
    queryKey: ["acesso", "unidades"],
    enabled: ehGerente,
    queryFn: async () => (await apiClient.get<{ data: Item[] }>("/api/v1/units")).data,
  });
  const funisDaPessoa = useQuery({
    queryKey: ["acesso", "funis-da-pessoa", member.user_id],
    enabled: ehOperador,
    queryFn: async () => (await apiClient.get<{ data: { pipeline_ids: string[] } }>(`/api/v1/team/${member.user_id}/pipelines`)).data.pipeline_ids,
  });
  const unidadesDaPessoa = useQuery({
    queryKey: ["acesso", "unidades-da-pessoa", member.user_id],
    enabled: ehGerente,
    queryFn: async () => (await apiClient.get<{ data: { unit_ids: string[] } }>(`/api/v1/team/${member.user_id}/units`)).data.unit_ids,
  });

  const [marcadosFunis, setMarcadosFunis] = useState<string[] | null>(null);
  const [marcadasUnidades, setMarcadasUnidades] = useState<string[] | null>(null);
  // As caixas acompanham o servidor ENQUANTO a pessoa não mexeu nelas. Semear só uma vez deixava o cache antigo mandar:
  // o admin mudava o acesso pela tela do funil e este diálogo, ao salvar, desfazia a mudança (revisão do #271).
  const [mexeuFunis, setMexeuFunis] = useState(false);
  const [mexeuUnidades, setMexeuUnidades] = useState(false);
  useEffect(() => { if (funisDaPessoa.data && !mexeuFunis) setMarcadosFunis(funisDaPessoa.data); }, [funisDaPessoa.data, mexeuFunis]);
  useEffect(() => { if (unidadesDaPessoa.data && !mexeuUnidades) setMarcadasUnidades(unidadesDaPessoa.data); }, [unidadesDaPessoa.data, mexeuUnidades]);

  const salvar = useMutation({
    mutationFn: async () => {
      if (ehOperador && marcadosFunis) {
        await apiClient.put(`/api/v1/team/${member.user_id}/pipelines`, { pipeline_ids: marcadosFunis });
      }
      if (ehGerente && marcadasUnidades) {
        await apiClient.put(`/api/v1/team/${member.user_id}/units`, { unit_ids: marcadasUnidades });
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["acesso"] });
      toast.success(t("Acesso atualizado."));
      onClose();
    },
    onError: showApiError,
  });

  const alternar = (lista: string[], id: string) => (lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id]);
  const carregando =
    (ehOperador && (marcadosFunis === null || (funisDaPessoa.isFetching && !mexeuFunis))) ||
    (ehGerente && (marcadasUnidades === null || (unidadesDaPessoa.isFetching && !mexeuUnidades)));

  return (
    <Dialog open onOpenChange={(open) => !open && !salvar.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto" data-testid="acesso-da-pessoa">
        <DialogHeader>
          <DialogTitle>{t("Acesso de")} {nome}</DialogTitle>
          <DialogDescription>
            {t("Por enquanto isto só guarda a escolha: nada muda para ninguém até o acesso por unidade ser ligado.")}
          </DialogDescription>
        </DialogHeader>

        {!ehOperador && !ehGerente && (
          <p className="text-sm text-muted-foreground">{t("Administradores veem todos os funis e todas as unidades.")}</p>
        )}

        {ehOperador && (
          <fieldset className="space-y-2" data-testid="funis-liberados">
            <legend className="text-sm font-medium">{t("Funis liberados")}</legend>
            {(funis.data ?? []).length === 0 && <p className="text-xs text-muted-foreground">{t("Nenhum funil.")}</p>}
            {(funis.data ?? []).map((f) => (
              <label key={f.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={(marcadosFunis ?? []).includes(f.id)}
                  disabled={marcadosFunis === null}
                  onChange={() => { setMexeuFunis(true); setMarcadosFunis((l) => alternar(l ?? [], f.id)); }}
                />
                {f.name}
              </label>
            ))}
          </fieldset>
        )}

        {ehGerente && (
          <fieldset className="space-y-2" data-testid="unidades-do-gerente">
            <legend className="text-sm font-medium">{t("Unidades que gerencia")}</legend>
            {(unidades.data ?? []).length === 0 && <p className="text-xs text-muted-foreground">{t("Nenhuma unidade cadastrada.")}</p>}
            {(unidades.data ?? []).map((u) => (
              <label key={u.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={(marcadasUnidades ?? []).includes(u.id)}
                  disabled={marcadasUnidades === null}
                  onChange={() => { setMexeuUnidades(true); setMarcadasUnidades((l) => alternar(l ?? [], u.id)); }}
                />
                {u.name}
              </label>
            ))}
          </fieldset>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={salvar.isPending}>{t("Cancelar")}</Button>
          <Button onClick={() => salvar.mutate()} disabled={salvar.isPending || carregando || (!ehOperador && !ehGerente)}>
            {t("Salvar")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
