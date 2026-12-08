"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/hooks/i18n/useT";
import { useSendMessage } from "@/hooks/inbox/useSendMessage";
import { apiClient } from "@/lib/api/client";
import { textoPreenchido, type ModeloDaConversa } from "@/lib/channels/modelos-na-tela";
import { cn } from "@/lib/utils";

/**
 * A janela fechou — e aqui está o caminho de volta.
 *
 * ─── Por que barrar sem oferecer saída não serve ────────────────────────────
 *
 * O commit anterior barrou o texto livre fora das 24h, que era o pedido. Só que
 * barrar sem oferecer o modelo deixa o operador SEM caminho: ele vê "só modelo
 * aprovado sai daqui" e não tem como mandar um. A plataforma do parceiro faz
 * exatamente isto na mesma situação — barra o texto e abre o seletor.
 *
 * ─── Só as APROVADAS, e só as DESTE número ──────────────────────────────────
 *
 * A lista vem da conversa (`/conversations/[id]/templates`): o servidor sabe o número e o canal, e a tela não precisa
 * saber de quem é a regra. Listar uma em revisão, ou de outro número, seria oferecer um caminho que falha no clique.
 *
 * ─── As variáveis ───────────────────────────────────────────────────────────
 *
 * Um campo por variável (texto, link de mídia, cupom, final de link) e "Enviar" só com todas preenchidas. A prévia é o
 * mesmo texto que vai no `body` do envio e fica no histórico.
 */
const TIPOS_DE_LINK = new Set(["image", "video", "document"]);

type Props = { conversationId: string; motivo: string };

export function JanelaFechadaAviso(props: Props) {
  // A `key` zera o formulário na troca de conversa: o que foi digitado para um cliente não vai para outro.
  return <Formulario key={props.conversationId} {...props} />;
}

function Formulario({ conversationId, motivo }: Props) {
  const t = useT();
  const send = useSendMessage();
  const [escolhido, setEscolhido] = useState("");
  const [valores, setValores] = useState<Record<string, string>>({});

  const { data, isError, isLoading } = useQuery({
    queryKey: ["modelos-da-conversa", conversationId],
    queryFn: async () =>
      apiClient.get<{ data: { templates: ModeloDaConversa[] } }>(
        `/api/v1/conversations/${conversationId}/templates`,
      ),
    staleTime: 30_000,
  });

  const modelos = data?.data.templates ?? [];
  const atual = modelos.find((m) => `${m.name}|${m.language}` === escolhido) ?? null;
  const falta = atual?.slots.some((s) => !valores[s.field]?.trim()) ?? false;
  const texto = atual ? textoPreenchido(atual.components, valores) : "";

  function enviar() {
    if (!atual || falta) return;
    send.mutate(
      {
        conversation_id: conversationId,
        type: "template",
        template_name: atual.name,
        template_language: atual.language,
        template_values: Object.fromEntries(atual.slots.map((s) => [s.field, valores[s.field]!.trim()])),
        // O `body` não é decorativo: o envio exige um, e é o que o histórico mostra. Sem texto na definição, o nome.
        body: texto || atual.name,
      },
      {
        onSuccess: () => {
          setEscolhido("");
          setValores({});
          toast.success(t("Modelo enviado — a janela reabre quando o cliente responder."));
        },
        onError: (e: unknown) =>
          toast.error(e instanceof Error ? e.message : t("Não consegui enviar o modelo.")),
      },
    );
  }

  return (
    <div className="max-h-[50vh] overflow-y-auto border-t border-amber-300 bg-amber-50/60 px-4 py-3 dark:border-amber-800/60 dark:bg-amber-950/30">
      <p className="mb-2 text-xs text-amber-900 dark:text-amber-200">{motivo}</p>

      {isLoading ? null : isError ? (
        // Falha de leitura não é "nenhum modelo": dizer isso mandaria criar um que já existe.
        <p className="text-xs text-amber-900/80 dark:text-amber-200/80">{t("Não consegui carregar os modelos.")}</p>
      ) : modelos.length === 0 ? (
        // Sem modelo aprovado não há saída por aqui, e dizer isso é melhor que um seletor vazio.
        <p className="text-xs text-amber-900/80 dark:text-amber-200/80">
          {t("Nenhum modelo aprovado ainda. Crie um em")} <strong>{t("Conexões → Templates")}</strong>{" "}
          {t("e envie quando a plataforma aprovar.")}
        </p>
      ) : (
        <div className="space-y-2">
          <select
              value={escolhido}
              onChange={(e) => {
                setEscolhido(e.target.value);
                setValores({});
              }}
              disabled={send.isPending}
              aria-label={t("Modelo aprovado")}
              className={cn(
                "h-9 w-full rounded-xl border border-input bg-background px-2 text-sm",
                "focus:outline-hidden focus:ring-1 focus:ring-ring",
              )}
            >
              <option value="">{t("Escolha um modelo aprovado…")}</option>
              {modelos.map((m) => (
                <option key={`${m.name}|${m.language}`} value={`${m.name}|${m.language}`}>
                  {m.name} ({m.language})
                  {m.slots.length > 0 ? ` · ${m.slots.length} ${t("parâmetro(s)")}` : ""}
                </option>
              ))}
            </select>

          {atual?.slots.map((s) => (
            <label key={s.field} className="block text-[11px] text-amber-900 dark:text-amber-200">
              {s.label}
              <Input
                type={TIPOS_DE_LINK.has(s.expects) ? "url" : "text"}
                value={valores[s.field] ?? ""}
                onChange={(e) => setValores((v) => ({ ...v, [s.field]: e.target.value }))}
                disabled={send.isPending}
                className="mt-0.5 h-8 bg-background text-sm text-foreground"
              />
            </label>
          ))}

          {/* Prévia e botão ficam presos na base: o aviso divide a altura com a conversa, e o formulário rola. */}
          <div className="sticky -bottom-3 -mx-4 space-y-2 border-t border-amber-300/60 bg-amber-50 px-4 py-2 dark:border-amber-800/60 dark:bg-amber-950">
            {atual && texto && (
              <div className="max-h-16 overflow-y-auto rounded-xl border border-border bg-background px-3 py-1.5">
                <div className="text-[11px] font-medium text-muted-foreground">{t("Prévia")}</div>
                <p data-testid="previa-do-modelo" className="whitespace-pre-wrap text-sm">
                  {texto}
                </p>
              </div>
            )}
            <Button type="button" size="sm" onClick={enviar} disabled={!atual || falta || send.isPending}>
              {send.isPending ? t("Enviando…") : t("Enviar modelo")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
