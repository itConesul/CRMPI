"use client";
/**
 * A seção ETIQUETAS da tela de atendimento (PRD-06 / #72, T4: RF-08, RF-09).
 *
 * O vocabulário de etiquetas das conversas (`settings.canonical_conversation_tags`) tinha rota de leitura e NENHUMA
 * tela para vê-lo ou mudá-lo — configuração alterável só por quem abre o banco. Esta seção é a porta (doutrina: "toda
 * configuração tem superfície"): o `manager`+ inclui e retira etiquetas e escolhe a cor de cada uma, numa paleta fixa
 * cujo contraste já foi conferido (a mesma das colunas do funil). A cor só aparece nas conversas na T5; aqui ela já
 * vale para quando chegar.
 *
 * Retirar uma etiqueta do vocabulário NÃO a retira das conversas onde ela já está: o aviso diz isso antes de salvar.
 *
 * A rota é `manager`+ e a página já barra quem é menos que isso, então não há modo "só leitura" aqui.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { CORES_DA_ETIQUETA, frenteDaEtiqueta, type MapaDeCores } from "@/lib/conversas/cores-da-etiqueta";
import { conversationTagSchema } from "@/lib/schemas/messaging";

/** Limite do vocabulário — o mesmo da rota (`canonicalConversationTagsSchema`). */
const MAXIMO_DE_ETIQUETAS = 50;

interface Props {
  initialTags: string[];
  initialColors: MapaDeCores;
}

export function EtiquetasSecao({ initialTags, initialColors }: Props) {
  const t = useT();
  const queryClient = useQueryClient();
  const [isPending, startTransition] = useTransition();

  const [salvo, setSalvo] = useState({ tags: initialTags, colors: initialColors });
  const [tags, setTags] = useState<string[]>(initialTags);
  const [cores, setCores] = useState<MapaDeCores>(initialColors);
  const [nova, setNova] = useState("");
  const [erroDaNova, setErroDaNova] = useState<string | null>(null);

  const sujo = JSON.stringify({ tags, cores: soDasEtiquetas(tags, cores) }) !==
    JSON.stringify({ tags: salvo.tags, cores: soDasEtiquetas(salvo.tags, salvo.colors) });

  function incluir() {
    const lida = conversationTagSchema.safeParse(nova);
    if (!lida.success) {
      setErroDaNova(t("Escreva o nome da etiqueta (até 40 letras)."));
      return;
    }
    if (tags.includes(lida.data)) {
      setErroDaNova(t("Essa etiqueta já está na lista."));
      return;
    }
    if (tags.length >= MAXIMO_DE_ETIQUETAS) {
      setErroDaNova(t("O limite é de 50 etiquetas."));
      return;
    }
    setTags((l) => [...l, lida.data]);
    setNova("");
    setErroDaNova(null);
  }

  function retirar(etiqueta: string) {
    setTags((l) => l.filter((x) => x !== etiqueta));
    setCores((c) => {
      const { [etiqueta]: _fora, ...resto } = c;
      return resto;
    });
  }

  function escolher(etiqueta: string, hex: string | null) {
    setCores((c) => {
      if (hex === null) {
        const { [etiqueta]: _fora, ...resto } = c;
        return resto;
      }
      return { ...c, [etiqueta]: hex };
    });
  }

  function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!sujo) return;
    const corpo = { tags, colors: soDasEtiquetas(tags, cores) };
    startTransition(async () => {
      try {
        await apiClient.put("/api/v1/conversation-tags", corpo);
        setSalvo({ tags: corpo.tags, colors: corpo.colors });
        // A caixa de entrada sugere etiquetas a partir desta lista: sem isto ela mostraria a antiga por minutos.
        await queryClient.invalidateQueries({ queryKey: ["conversation-tag-vocabulary"] });
        toast.success(t("Etiquetas salvas."));
      } catch (err) {
        toast.error(err instanceof Error ? t(err.message) : t("Não consegui salvar."));
      }
    });
  }

  return (
    <section className="flex max-w-3xl flex-col gap-4" data-testid="secao-etiquetas" aria-labelledby="titulo-etiquetas">
      <div>
        <h2 id="titulo-etiquetas" className="font-serif text-2xl font-bold tracking-tight">
          {t("Etiquetas das conversas")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t(
            "As etiquetas que sua equipe usa para organizar as conversas. Cada uma pode ter uma cor, escolhida entre as da lista — elas foram escolhidas para o nome continuar legível.",
          )}
        </p>
      </div>

      <form onSubmit={salvar} className="flex flex-col gap-4">
        <Card className="space-y-3 p-4">
          <div className="flex items-end gap-2">
            <div className="flex-1 space-y-1">
              <Label htmlFor="etiqueta-nova">{t("Nova etiqueta")}</Label>
              <Input
                id="etiqueta-nova"
                data-testid="etiqueta-nova"
                value={nova}
                maxLength={40}
                disabled={isPending}
                onChange={(e) => {
                  setNova(e.target.value);
                  setErroDaNova(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    incluir();
                  }
                }}
              />
            </div>
            <Button type="button" variant="outline" data-testid="etiqueta-incluir" disabled={isPending} onClick={incluir}>
              {t("Incluir")}
            </Button>
          </div>
          {erroDaNova ? (
            <p className="text-xs text-destructive" role="alert" data-testid="etiqueta-erro">
              {erroDaNova}
            </p>
          ) : null}

          {tags.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="etiquetas-vazio">
              {t("Nenhuma etiqueta na lista ainda. Quem atende pode escrever uma etiqueta nova na conversa mesmo assim.")}
            </p>
          ) : (
            <ul className="space-y-3" data-testid="etiquetas-lista">
              {tags.map((etiqueta) => {
                const hex = cores[etiqueta] ?? null;
                return (
                  <li
                    key={etiqueta}
                    className="flex flex-col gap-2 border-b border-border pb-3 last:border-b-0 last:pb-0"
                    data-testid={`etiqueta-${etiqueta}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="inline-flex max-w-[60%] items-center truncate rounded-full border px-2.5 py-0.5 text-xs font-medium"
                        style={
                          hex
                            ? { backgroundColor: hex, color: frenteDaEtiqueta(hex), borderColor: hex }
                            : undefined
                        }
                        data-testid={`etiqueta-previa-${etiqueta}`}
                      >
                        {etiqueta}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-testid={`etiqueta-retirar-${etiqueta}`}
                        aria-label={`${t("Retirar da lista")}: ${etiqueta}`}
                        disabled={isPending}
                        onClick={() => retirar(etiqueta)}
                      >
                        {t("Retirar da lista")}
                      </Button>
                    </div>
                    <div role="radiogroup" aria-label={`${t("Cor")}: ${etiqueta}`} className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={hex === null}
                        data-testid={`etiqueta-cor-${etiqueta}-nenhuma`}
                        disabled={isPending}
                        onClick={() => escolher(etiqueta, null)}
                        className="h-7 rounded-full border px-2 text-xs aria-checked:ring-2 aria-checked:ring-ring"
                      >
                        {t("Sem cor")}
                      </button>
                      {CORES_DA_ETIQUETA.map((cor) => (
                        <button
                          key={cor.id}
                          type="button"
                          role="radio"
                          aria-checked={hex === cor.hex}
                          aria-label={t(cor.rotulo)}
                          title={t(cor.rotulo)}
                          data-testid={`etiqueta-cor-${etiqueta}-${cor.id}`}
                          disabled={isPending}
                          onClick={() => escolher(etiqueta, cor.hex)}
                          className="h-7 w-7 rounded-full border-2 border-transparent aria-checked:border-foreground aria-checked:ring-2 aria-checked:ring-ring"
                          style={{ backgroundColor: cor.hex }}
                        />
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <p className="text-xs text-muted-foreground">
            {t("Retirar uma etiqueta da lista não a tira das conversas onde ela já está: ali ela continua, só sem cor.")}
          </p>
        </Card>

        <div className="flex items-center gap-3">
          <Button type="submit" data-testid="etiquetas-salvar" disabled={isPending || !sujo}>
            {isPending ? t("Salvando…") : t("Salvar etiquetas")}
          </Button>
          {sujo ? <span className="text-xs text-muted-foreground">{t("Há mudanças não salvas.")}</span> : null}
        </div>
      </form>
    </section>
  );
}

/** As cores só das etiquetas que estão na lista — o que a rota grava (a de etiqueta retirada é descartada). */
function soDasEtiquetas(tags: string[], cores: MapaDeCores): MapaDeCores {
  const saida: MapaDeCores = {};
  for (const etiqueta of tags) {
    const hex = cores[etiqueta];
    if (hex) saida[etiqueta] = hex;
  }
  return saida;
}
