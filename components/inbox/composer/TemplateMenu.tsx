"use client";
import { useT } from "@/hooks/i18n/useT";
import type { MessageTemplate } from "@/hooks/inbox/useMessageTemplates";

/** Estado do slash-menu a partir do texto do composer. Puro (testável). */
export function resolveSlash(text: string): { open: boolean; query: string } {
  if (!text.startsWith("/")) return { open: false, query: "" };
  const rest = text.slice(1);
  if (/\s/.test(rest)) return { open: false, query: "" };
  return { open: true, query: rest };
}

/** O filtro do menu. O Composer usa o mesmo para saber quantos itens o teclado percorre. */
export function filtrarRespostas(templates: MessageTemplate[], query: string): MessageTemplate[] {
  const q = query.toLowerCase();
  return templates.filter(
    (tpl) => tpl.title.toLowerCase().includes(q) || (tpl.shortcut ?? "").toLowerCase().includes(q),
  );
}

interface Props {
  /** Índice do item ativo, na lista JÁ filtrada. */
  ativo?: number;
  onAtivo?: (indice: number) => void;
  open: boolean;
  query: string;
  templates: MessageTemplate[];
  onPick: (t: MessageTemplate) => void;
  onClose: () => void;
}

export function TemplateMenu({ open, query, templates, onPick, onClose: _onClose, ativo = 0, onAtivo }: Props) {
  const t = useT();
  if (!open) return null;
  const filtered = filtrarRespostas(templates, query);
  return (
    <div
      className="absolute bottom-14 left-3 z-20 max-h-64 w-80 overflow-y-auto rounded-2xl border border-border bg-popover p-1 shadow-lg"
      role="listbox"
      aria-label={t("Templates de script")}
    >
      {filtered.length === 0 ? (
        <div className="px-3 py-2 text-xs text-muted-foreground">{t("Nenhum template. Crie em Configurações.")}</div>
      ) : (
        filtered.map((tpl, i) => (
          <button
            key={tpl.id}
            type="button"
            role="option"
            aria-selected={i === ativo}
            // A lista rola: o item escolhido pelas setas precisa continuar à vista.
            ref={i === ativo ? (el) => el?.scrollIntoView?.({ block: "nearest" }) : undefined}
            className={
              "flex w-full flex-col items-start gap-0.5 rounded-xl px-3 py-2 text-left hover:bg-muted" +
              (i === ativo ? " bg-muted" : "")
            }
            // Sem isto o clique tira o foco do textarea.
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => onAtivo?.(i)}
            onClick={() => onPick(tpl)}
          >
            <span className="text-sm font-medium">{tpl.title}</span>
            <span className="line-clamp-1 text-xs text-muted-foreground">{tpl.body}</span>
          </button>
        ))
      )}
    </div>
  );
}
