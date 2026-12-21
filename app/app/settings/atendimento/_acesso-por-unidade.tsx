"use client";
/**
 * O ASSISTENTE DE ATIVAÇÃO do acesso por unidade (spec 263, PR8). Só o `admin` o vê, como a rota.
 *
 * Mostra, ANTES de ligar, o que mudaria (calculado em modo leitura pelo servidor: quantos atendentes ficariam sem funil,
 * quantos cards deixariam de ser vistos pelo dono, quantos gerentes sem unidade, quanto dado antigo segue aberto), oferece o
 * atalho explícito "liberar todos os funis atuais aos atendentes atuais" e liga/desliga com confirmação. Ligar exige o
 * isolamento por departamento já ligado: sem ele o botão não é oferecido e a tela diz o que falta.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

interface Previa {
  operadores: number;
  operadores_sem_nenhum_funil: number;
  cards_que_saem_de_vista_do_dono: number;
  gerentes: number;
  gerentes_sem_unidade: number;
  funis: number;
  funis_sem_departamento: number;
  departamentos: number;
  departamentos_sem_unidade: number;
  numeros_sem_departamento: number;
}
interface Estado {
  enabled: boolean;
  department_isolation_enabled: boolean;
  pending_security: Array<{ id: string; description: string }>;
  preview: Previa;
  /** D-4: números sem departamento ou funil de entrada e departamentos sem unidade travam o "ligar". */
  missing_structure?: {
    numeros_sem_departamento_ou_funil: Array<{ id: string; nome: string }>;
    departamentos_sem_unidade: Array<{ id: string; nome: string }>;
  };
}

const CHAVE = ["unit-access"] as const;

export function AcessoPorUnidadeSecao() {
  const t = useT();
  const qc = useQueryClient();
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, startTransition] = useTransition();
  const { data, isLoading, isError } = useQuery({
    queryKey: CHAVE,
    queryFn: async () => (await apiClient.get<{ data: Estado }>("/api/v1/settings/unit-access")).data,
  });

  function agir(acao: () => Promise<unknown>, sucesso: string) {
    startTransition(async () => {
      try {
        await acao();
        setConfirmando(false);
        await qc.invalidateQueries({ queryKey: CHAVE });
        toast.success(t(sucesso));
      } catch (err) {
        toast.error(err instanceof Error ? t(err.message) : t("Não consegui salvar."));
      }
    });
  }

  if (isLoading) return null;
  if (isError || !data) {
    return <Card className="p-4 text-sm text-muted-foreground">{t("Não foi possível carregar o acesso por unidade.")}</Card>;
  }
  const p = data.preview;
  const faltaIsolamento = !data.enabled && !data.department_isolation_enabled;
  const pendencias = data.enabled ? [] : (data.pending_security ?? []);
  const numerosFaltando = data.enabled ? [] : (data.missing_structure?.numeros_sem_departamento_ou_funil ?? []);
  const departamentosFaltando = data.enabled ? [] : (data.missing_structure?.departamentos_sem_unidade ?? []);
  const faltaEstrutura = numerosFaltando.length > 0 || departamentosFaltando.length > 0;
  const travado = pendencias.length > 0 || faltaEstrutura;

  return (
    <Card className="space-y-3 p-4" data-testid="acesso-por-unidade">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-medium">{t("Acesso por unidade")}</h3>
          <p className="text-xs text-muted-foreground" data-testid="acesso-por-unidade-estado">
            {data.enabled ? t("Ligado") : t("Desligado")}
          </p>
        </div>
        {data.enabled ? (
          <Button type="button" variant="outline" size="sm" disabled={ocupado} onClick={() => agir(() => apiClient.patch("/api/v1/settings/unit-access", { enabled: false }), "Acesso por unidade desligado.")}>
            {t("Desligar acesso por unidade")}
          </Button>
        ) : (
          <Button type="button" size="sm" disabled={ocupado || confirmando || faltaIsolamento || travado} data-testid="acesso-por-unidade-ligar" onClick={() => setConfirmando(true)}>
            {t("Ligar acesso por unidade")}
          </Button>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        {t("Com o acesso por unidade ligado, o gerente vê só as unidades dele; atendente e quem só visualiza veem só os funis liberados a eles. Desligado, nada disso vale.")}
      </p>
      {faltaEstrutura && (
        <div className="space-y-1 text-sm text-amber-700" role="status" data-testid="acesso-por-unidade-falta-estrutura">
          <p className="font-medium">{t("Antes de ligar, complete a estrutura. Com o acesso ligado, conversa sem departamento com unidade fica só com o administrador.")}</p>
          {numerosFaltando.length > 0 && (
            <p>
              {t("Números sem departamento ou funil de entrada:")} {numerosFaltando.map((n) => n.nome).join(", ")}.{" "}
              <a href="/app/connections" className="underline">{t("Ajustar em Conexões")}</a>
            </p>
          )}
          {departamentosFaltando.length > 0 && (
            <p>
              {t("Departamentos sem unidade:")} {departamentosFaltando.map((d) => d.nome).join(", ")}.{" "}
              {t("Ajuste na seção Unidades, nesta página.")}
            </p>
          )}
        </div>
      )}
      {pendencias.length > 0 && (
        <div className="space-y-1 text-sm text-amber-700" role="status" data-testid="acesso-por-unidade-pendencias">
          <p className="font-medium">{t("Pendências de segurança que impedem de ligar:")}</p>
          <ul className="list-disc pl-5">
            {pendencias.map((p) => (
              <li key={p.id} data-testid={`pendencia-${p.id}`}>{t(p.description)}</li>
            ))}
          </ul>
        </div>
      )}
      {faltaIsolamento && (
        <p className="text-sm text-amber-700" role="status" data-testid="acesso-por-unidade-falta-isolamento">
          {t("Ligue antes o isolamento por departamento. O acesso por unidade vem um degrau acima dele.")}
        </p>
      )}

      {!data.enabled && (
        <div className="space-y-2 border-t pt-3 text-sm" data-testid="acesso-por-unidade-previa">
          <p className="font-medium">{t("O que mudaria se você ligasse agora:")}</p>
          <ul className="list-disc space-y-1 pl-5">
            <li data-testid="previa-sem-funil">{`${p.operadores_sem_nenhum_funil} ${t("de")} ${p.operadores} ${t("atendentes e visualizadores ficariam sem nenhum funil liberado.")}`}</li>
            <li data-testid="previa-cards">{`${p.cards_que_saem_de_vista_do_dono} ${t("negócios abertos deixariam de ser vistos pelo responsável (continuam com ele).")}`}</li>
            <li>{`${p.gerentes_sem_unidade} ${t("de")} ${p.gerentes} ${t("gerentes não têm unidade e só veem o que não pertence a nenhuma.")}`}</li>
            <li>{`${p.funis_sem_departamento} ${t("de")} ${p.funis} ${t("funis, e")} ${p.departamentos_sem_unidade} ${t("de")} ${p.departamentos} ${t("departamentos, estão sem ligação. Funil sem departamento segue aberto aos gerentes; departamento sem unidade impede de ligar.")}`}</li>
            <li>{`${p.numeros_sem_departamento} ${t("números de WhatsApp estão sem departamento.")}`}</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={ocupado}
              data-testid="acesso-por-unidade-liberar-todos"
              onClick={() => agir(async () => {
                const r = await apiClient.post<{ data: { granted: number } }>("/api/v1/settings/unit-access/grant-all", {});
                toast.info(`${r.data.granted} ${t("acessos concedidos.")}`);
              }, "Funis liberados aos atendentes atuais.")}
            >
              {t("Liberar todos os funis atuais aos atendentes atuais")}
            </Button>
          </div>
        </div>
      )}

      {!data.enabled && confirmando && (
        <div className="space-y-2 border-t pt-3 text-sm" data-testid="acesso-por-unidade-confirmacao">
          <p>{t("Confirmar muda o que as pessoas veem imediatamente. Você pode desligar a qualquer momento.")}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={ocupado} data-testid="acesso-por-unidade-confirmar" onClick={() => agir(() => apiClient.patch("/api/v1/settings/unit-access", { enabled: true }), "Acesso por unidade ligado.")}>
              {t("Confirmar e ligar")}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmando(false)}>
              {t("Cancelar")}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
