/**
 * O modelo aprovado do ponto de vista de quem o PREENCHE na conversa (#71, RF-04).
 *
 * Fica no seam porque lê o formato de definição do canal; a tela recebe campos e texto prontos e não sabe de quem é o
 * formato. Os campos saem de `deriveTemplateContract`, a mesma derivação que monta o envio: ninguém conta variável à mão
 * (`docs/doctrine/restricao-de-canal.md`, contrato de parâmetros).
 */
import { slotKey } from "./meta/build-components";
import {
  deriveTemplateContract,
  describeAddress,
  type ParamSlot,
  type SlotExpects,
} from "./meta/template-contract";

export interface CampoDoModelo {
  /** A chave em `template_values`. */
  field: string;
  label: string;
  expects: SlotExpects;
}

export interface ModeloDaConversa {
  name: string;
  language: string;
  components: unknown[];
  slots: CampoDoModelo[];
}

/** O que pedir quando a variável não está no meio de um texto. */
const PEDIDO: Partial<Record<SlotExpects, string>> = {
  image: "link da imagem",
  video: "link do vídeo",
  document: "link do documento",
  coupon_code: "código do cupom",
  url_suffix: "final do link",
};

function rotulo(slot: ParamSlot, traduzir: (texto: string) => string): string {
  const pedido = PEDIDO[slot.expects];
  // Texto começa dizendo QUAL variável: duas na mesma frase teriam rótulos quase iguais.
  const onde = traduzir(describeAddress(slot.address)) + (pedido ? "" : ` {{${slot.key}}}`);
  if (pedido && slot.expects !== "url_suffix") return `${onde}: ${traduzir(pedido)}`;
  const trecho = `${slot.contextBefore}{{${slot.key}}}${slot.contextAfter}`;
  return pedido ? `${onde}: ${traduzir(pedido)} (${trecho})` : `${onde}: ${trecho}`;
}

export function camposDoModelo(
  modelo: { name: string; language: string; parameter_format?: string; components: unknown },
  traduzir: (texto: string) => string,
): CampoDoModelo[] {
  const contrato = deriveTemplateContract({
    name: modelo.name,
    language: modelo.language,
    ...(modelo.parameter_format ? { parameter_format: modelo.parameter_format } : {}),
    components: modelo.components as never,
  });
  return contrato.slots.map((s) => ({
    field: slotKey(s.address, s.key),
    label: rotulo(s, traduzir),
    expects: s.expects,
  }));
}

/**
 * Cabeçalho e corpo com os valores aplicados PELA POSIÇÃO: o `{{1}}` do cabeçalho e o do corpo são campos diferentes.
 * É a prévia e é o `body` gravado no histórico. Variável sem valor continua escrita.
 */
export function textoPreenchido(components: unknown, valores: Record<string, string>): string {
  const lista = Array.isArray(components) ? (components as Array<{ type?: unknown; text?: unknown }>) : [];
  const partes: string[] = [];
  for (const c of lista) {
    const tipo = String(c.type ?? "").toUpperCase();
    if ((tipo !== "HEADER" && tipo !== "BODY") || typeof c.text !== "string" || c.text === "") continue;
    const kind = tipo === "HEADER" ? ("header" as const) : ("body" as const);
    partes.push(
      c.text.replace(/\{\{(\w+)\}\}/g, (literal, chave: string) => valores[slotKey({ kind }, chave)]?.trim() || literal),
    );
  }
  return partes.join("\n\n");
}
