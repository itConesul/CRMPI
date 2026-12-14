/**
 * A cor das etiquetas de conversa (PRD-06 / #72, T4: RF-08, RF-09, RNF-01).
 *
 * ⚠️ UMA PALETA SÓ. As etiquetas usam a MESMA paleta fixa das colunas do funil (`lib/leads/cores-de-etapa.ts`),
 * não uma segunda lista: um segundo conjunto de hex com o mesmo propósito seria duas verdades que envelhecem
 * separadas, e o teste de contraste (`tests/unit/etiqueta-cores.test.ts`) mede esta via aquela. Paleta fixa e não
 * cor livre pelo mesmo motivo de lá: o texto sobre a cor é calculado (`frenteDaEtiqueta`), e um amarelo-claro livre
 * entregaria etiqueta ilegível numa tela que a equipe lê o dia inteiro.
 *
 * ⚠️ ONDE A COR MORA. Em `organizations.settings.conversation_tag_colors`, um mapa `{ "<etiqueta>": "#rrggbb" }`
 * SEPARADO da lista `canonical_conversation_tags` (que segue sendo uma lista de textos): o `agent.sh` reverte a
 * imagem e nunca o banco, e uma imagem anterior leria um vocabulário em forma de objetos como lista vazia
 * (`.catch([])`). Sem coluna nova, sem migration. Etiqueta sem cor, ou cor de etiqueta que saiu do vocabulário,
 * simplesmente não pinta — o visual é o de hoje.
 */
import { melhorFrenteSobre } from "@/lib/branding/contraste";
import { CORES_DE_ETAPA, corDaPaleta, type CorDeEtapa } from "@/lib/leads/cores-de-etapa";

export type CorDeEtiqueta = CorDeEtapa;

/** A paleta, na ordem em que a tela a mostra. */
export const CORES_DA_ETIQUETA: readonly CorDeEtiqueta[] = CORES_DE_ETAPA;

/** A cor da paleta que corresponde a este hex (sem diferenciar maiúscula), ou `null`. */
export function corDaEtiquetaNaPaleta(hex: string | null | undefined): CorDeEtiqueta | null {
  return corDaPaleta(hex);
}

/** Branco ou preto, o que contrastar mais sobre o fundo. Aceita qualquer `#rrggbb`. */
export function frenteDaEtiqueta(fundo: string): string {
  return melhorFrenteSobre(fundo);
}

export type MapaDeCores = Record<string, string>;

/**
 * Lê o mapa gravado em `settings` e devolve só o que é uma cor da paleta, com o hex normalizado.
 *
 * NUNCA lança: config antiga ou corrompida no jsonb não pode derrubar a tela que serve para consertá-la, nem a
 * rota de leitura do inbox. O que não for objeto vira `{}`; entrada com cor fora da paleta é ignorada.
 */
export function lerMapaDeCores(bruto: unknown): MapaDeCores {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return {};
  const saida: MapaDeCores = {};
  for (const [etiqueta, hex] of Object.entries(bruto as Record<string, unknown>)) {
    if (typeof hex !== "string") continue;
    const cor = corDaPaleta(hex);
    if (cor) saida[etiqueta] = cor.hex;
  }
  return saida;
}

/**
 * O estilo de uma etiqueta pintada: fundo = a cor da paleta, texto = o que contrasta mais. Sem cor (ou com uma que não
 * é da paleta, por dado antigo), devolve `undefined` e a etiqueta fica com o visual de sempre.
 *
 * É o ÚNICO lugar que monta esse estilo: a seção de Configurações, o painel lateral e a lista de conversas o chamam,
 * para a mesma etiqueta nunca parecer diferente em duas telas.
 */
export function estiloDaEtiqueta(hex: string | null | undefined): { backgroundColor: string; color: string; borderColor: string } | undefined {
  const cor = corDaPaleta(hex);
  if (!cor) return undefined;
  return { backgroundColor: cor.hex, color: frenteDaEtiqueta(cor.hex), borderColor: cor.hex };
}
