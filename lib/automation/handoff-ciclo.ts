/**
 * Ciclo na passagem entre funis (spec 263, PR7 / D10, Q-10). Cada regra `handoff_to_pipeline` declara uma ARESTA: o card
 * ganho em `from` (funil de origem) gera um card em `to` (funil de destino). Uma cadeia A→B→C é permitida; uma regra que FECHA
 * ciclo (voltar a um funil já presente na cadeia) é recusada ao salvar. PURO: sem banco, testável.
 */
export interface ArestaDePassagem {
  ruleId: string | null;
  from: string;
  to: string;
}

/**
 * Devolve o caminho do ciclo que a aresta `nova` fecharia (`[from, to, ..., from]`), ou `null`.
 * `existentes` são as demais regras da organização (a própria regra, quando editada, fica de fora: quem chama a retira).
 */
export function cicloQueAArestaFecha(existentes: readonly ArestaDePassagem[], nova: ArestaDePassagem): string[] | null {
  if (nova.from === nova.to) return [nova.from, nova.to];
  const adj = new Map<string, string[]>();
  for (const e of existentes) {
    const l = adj.get(e.from) ?? [];
    l.push(e.to);
    adj.set(e.from, l);
  }
  // Há caminho de `nova.to` até `nova.from`? Então `nova` fecha o ciclo.
  const pilha: Array<{ no: string; caminho: string[] }> = [{ no: nova.to, caminho: [nova.from, nova.to] }];
  const visto = new Set<string>();
  while (pilha.length > 0) {
    const { no, caminho } = pilha.pop()!;
    if (no === nova.from) return caminho;
    if (visto.has(no)) continue;
    visto.add(no);
    for (const prox of adj.get(no) ?? []) pilha.push({ no: prox, caminho: [...caminho, prox] });
  }
  return null;
}

/** As arestas declaradas por uma lista de ações de regra (`handoff_to_pipeline`). */
export function arestasDasAcoes(ruleId: string | null, acoes: ReadonlyArray<{ type: string; config?: unknown }>): ArestaDePassagem[] {
  const arestas: ArestaDePassagem[] = [];
  for (const a of acoes) {
    if (a.type !== "handoff_to_pipeline") continue;
    const c = (a.config ?? {}) as { source_pipeline_id?: unknown; pipeline_id?: unknown };
    if (typeof c.source_pipeline_id === "string" && typeof c.pipeline_id === "string") {
      arestas.push({ ruleId, from: c.source_pipeline_id, to: c.pipeline_id });
    }
  }
  return arestas;
}
