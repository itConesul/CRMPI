/**
 * Contas puras da Central de Gestão, sem acesso a banco. Moram fora de `resumo.ts` porque a tela (client component)
 * as importa, e `resumo.ts` puxa o client da sessão (`next/headers`), que não pode entrar no bundle do navegador.
 */
export interface Numeros {
  conversas_novas: number;
  atendimentos_encerrados: number;
  negocios_novos: number;
  ganhos: number;
  perdidos: number;
  valor_ganho_cents: number;
}

/** Pura: variação percentual contra o período anterior. `null` quando o anterior é zero (não há base para comparar). */
export function variacao(atual: number, anterior: number): number | null {
  if (anterior === 0) return null;
  return Math.round(((atual - anterior) / anterior) * 1000) / 10;
}

/** Pura: taxa de ganho entre os fechados (ganhos / (ganhos + perdidos)), em %, com uma casa. `null` sem fechados. */
export function taxaDeGanho(n: Pick<Numeros, "ganhos" | "perdidos">): number | null {
  const fechados = n.ganhos + n.perdidos;
  return fechados === 0 ? null : Math.round((n.ganhos / fechados) * 1000) / 10;
}
