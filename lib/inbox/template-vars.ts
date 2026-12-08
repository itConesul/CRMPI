/**
 * Variáveis das respostas rápidas (Onda 5; PRD-05, #71).
 * Suporta {{nome}}, {{nome_cliente}}, {{primeiro_nome}} e {{nome_atendente}}. Variável sem valor ou
 * desconhecida mantém o literal `{{x}}` — nunca gera texto quebrado; quem impede o literal conhecido de
 * chegar ao cliente é `variaveisPorPreencher`, na hora do envio.
 */
export interface TemplateContact {
  name?: string | null;
  /** Nome completo de quem está atendendo. */
  attendantName?: string | null;
}

const VARIAVEL = /\{\{\s*([a-zA-Z_]+)\s*\}\}/g;

type Valores = { completo: string; primeiro: string; atendente: string };

/** A lista das variáveis conhecidas é esta tabela: o que está aqui é substituído e é vigiado no envio. */
const CONHECIDAS: Record<string, (v: Valores) => string> = {
  nome: (v) => v.completo,
  nome_cliente: (v) => v.completo,
  primeiro_nome: (v) => v.primeiro,
  nome_atendente: (v) => v.atendente,
};

const conhecida = (chave: string) => (Object.hasOwn(CONHECIDAS, chave) ? CONHECIDAS[chave] : undefined);

export function interpolateTemplate(body: string, contact: TemplateContact): string {
  const completo = (contact.name ?? "").trim();
  const valores: Valores = {
    completo,
    primeiro: completo.split(/\s+/)[0] ?? "",
    atendente: (contact.attendantName ?? "").trim(),
  };
  return body.replace(VARIAVEL, (literal, chave: string) => conhecida(chave.toLowerCase())?.(valores) || literal);
}

/** As variáveis conhecidas que ainda estão escritas no texto, como aparecem, sem repetir. */
export function variaveisPorPreencher(text: string): string[] {
  const sobrando = [...text.matchAll(VARIAVEL)].filter((m) => conhecida((m[1] ?? "").toLowerCase()));
  return [...new Set(sobrando.map((m) => m[0]))];
}
