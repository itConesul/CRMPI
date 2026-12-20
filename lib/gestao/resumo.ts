/**
 * O RESUMO DA CENTRAL DE GESTÃO: quantos chegaram, quantos foram atendidos, quantos negócios abriram, fecharam e se perderam
 * no período, comparados com o período anterior de mesmo tamanho, e o mesmo quebrado por funil.
 *
 * ## Escopo: a RLS, com o client da SESSÃO
 * Toda leitura aqui passa pelo client de quem pede. Com o acesso por unidade ligado, o gerente da Cone Sul só conta o que a
 * policy de `conversations` e de `crm_leads` deixa ele ver; o admin conta a organização inteira. Trocar por client admin
 * "porque é só contagem" faria o painel mostrar números de unidade que a pessoa não vê.
 *
 * ## Por que agregar no TypeScript
 * Os negócios do período chegam em UMA consulta por janela (só as colunas necessárias, com teto) e são agrupados aqui. Uma
 * contagem por funil e por métrica faria dezenas de idas ao banco a cada troca de filtro.
 */
import { createClient } from "@/lib/supabase/server";

/** Teto de linhas de negócio por janela. Passou dele, o resumo diz que foi cortado em vez de mentir. */
export const LIMITE_DE_NEGOCIOS = 10_000;

export interface FiltroDoResumo {
  organizationId: string;
  de: Date;
  ate: Date;
  unitId?: string | null;
  departmentId?: string | null;
  userId?: string | null;
}

export interface Numeros {
  conversas_novas: number;
  atendimentos_encerrados: number;
  negocios_novos: number;
  ganhos: number;
  perdidos: number;
  valor_ganho_cents: number;
}

export interface LinhaDeFunil extends Omit<Numeros, "conversas_novas" | "atendimentos_encerrados"> {
  pipeline_id: string;
}

export interface NegocioDaJanela {
  pipeline_id: string | null;
  status: string;
  value_cents: number | null;
  created_at: string;
  closed_at: string | null;
}

const ZERO: Numeros = {
  conversas_novas: 0,
  atendimentos_encerrados: 0,
  negocios_novos: 0,
  ganhos: 0,
  perdidos: 0,
  valor_ganho_cents: 0,
};

const dentro = (iso: string | null, de: Date, ate: Date) => {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return t >= de.getTime() && t < ate.getTime();
};

/** Pura: os números de negócio da janela, no total e por funil. Um negócio criado E fechado na janela conta nas duas colunas. */
export function agregarNegocios(
  negocios: readonly NegocioDaJanela[],
  de: Date,
  ate: Date,
): { total: Omit<Numeros, "conversas_novas" | "atendimentos_encerrados">; porFunil: LinhaDeFunil[] } {
  const porFunil = new Map<string, LinhaDeFunil>();
  const total = { negocios_novos: 0, ganhos: 0, perdidos: 0, valor_ganho_cents: 0 };
  for (const n of negocios) {
    const chave = n.pipeline_id ?? "sem_funil";
    const linha =
      porFunil.get(chave) ?? { pipeline_id: chave, negocios_novos: 0, ganhos: 0, perdidos: 0, valor_ganho_cents: 0 };
    if (dentro(n.created_at, de, ate)) {
      linha.negocios_novos += 1;
      total.negocios_novos += 1;
    }
    if (dentro(n.closed_at, de, ate)) {
      if (n.status === "won") {
        linha.ganhos += 1;
        total.ganhos += 1;
        linha.valor_ganho_cents += n.value_cents ?? 0;
        total.valor_ganho_cents += n.value_cents ?? 0;
      } else if (n.status === "lost") {
        linha.perdidos += 1;
        total.perdidos += 1;
      }
    }
    porFunil.set(chave, linha);
  }
  return {
    total,
    porFunil: [...porFunil.values()].filter((l) => l.negocios_novos + l.ganhos + l.perdidos > 0),
  };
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

/** Um id que não existe: recorte que não casa com nada (unidade sem departamento) devolve zero, nunca a organização inteira. */
const NENHUM = "00000000-0000-0000-0000-000000000000";

export interface Resumo {
  atual: Numeros;
  anterior: Numeros;
  por_funil: LinhaDeFunil[];
  cortado: boolean;
}

/**
 * O resumo do período e do anterior de mesmo tamanho. O client é criado AQUI, e é o da SESSÃO (`@/lib/supabase/server`): a
 * varredura de visibilidade enxerga isso e a RLS faz o recorte (ver o cabeçalho). Não aceita client por parâmetro de propósito:
 * um chamador que passasse o admin derrubaria o recorte sem erro nenhum na tela.
 */
export async function lerResumo(f: FiltroDoResumo): Promise<Resumo> {
  const db = await createClient();

  const departamentosDoFiltro = async (): Promise<string[] | null> => {
    if (f.departmentId) return [f.departmentId];
    if (!f.unitId) return null;
    const { data, error } = await db.from("departments").select("id").eq("organization_id", f.organizationId).eq("unit_id", f.unitId);
    if (error) throw new Error(error.message);
    return (data ?? []).map((d: { id: string }) => d.id);
  };

  const funisDosDepartamentos = async (deptos: string[]): Promise<string[]> => {
    if (deptos.length === 0) return [];
    const { data, error } = await db.from("crm_pipelines").select("id").eq("organization_id", f.organizationId).in("department_id", deptos);
    if (error) throw new Error(error.message);
    return (data ?? []).map((p: { id: string }) => p.id);
  };

  const numerosDaJanela = async (
    janela: { de: Date; ate: Date },
    deptos: string[] | null,
    funis: string[] | null,
  ): Promise<{ numeros: Numeros; porFunil: LinhaDeFunil[]; cortado: boolean }> => {
    const de = janela.de.toISOString();
    const ate = janela.ate.toISOString();
    const conversas = (coluna: "created_at" | "service_closed_at") => {
      let q = db
        .from("conversations")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", f.organizationId)
        .gte(coluna, de)
        .lt(coluna, ate);
      if (deptos) q = q.in("department_id", deptos.length ? deptos : [NENHUM]);
      if (f.userId) q = q.eq("assigned_to_user_id", f.userId);
      return q;
    };
    let negociosQ = db
      .from("crm_leads")
      .select("pipeline_id, status, value_cents, created_at, closed_at")
      .eq("organization_id", f.organizationId)
      .or(`and(created_at.gte.${de},created_at.lt.${ate}),and(closed_at.gte.${de},closed_at.lt.${ate})`)
      .limit(LIMITE_DE_NEGOCIOS + 1);
    if (funis) negociosQ = negociosQ.in("pipeline_id", funis.length ? funis : [NENHUM]);
    if (f.userId) negociosQ = negociosQ.eq("owner_user_id", f.userId);

    const [novas, encerradas, negocios] = await Promise.all([conversas("created_at"), conversas("service_closed_at"), negociosQ]);
    for (const r of [novas, encerradas, negocios]) if (r.error) throw new Error(r.error.message);
    const linhas = (negocios.data ?? []) as NegocioDaJanela[];
    const cortado = linhas.length > LIMITE_DE_NEGOCIOS;
    const { total, porFunil } = agregarNegocios(linhas.slice(0, LIMITE_DE_NEGOCIOS), janela.de, janela.ate);
    return {
      numeros: { ...ZERO, ...total, conversas_novas: novas.count ?? 0, atendimentos_encerrados: encerradas.count ?? 0 },
      porFunil,
      cortado,
    };
  };

  const deptos = await departamentosDoFiltro();
  const funis = deptos ? await funisDosDepartamentos(deptos) : null;
  const tamanho = f.ate.getTime() - f.de.getTime();
  const [atual, anterior] = await Promise.all([
    numerosDaJanela({ de: f.de, ate: f.ate }, deptos, funis),
    numerosDaJanela({ de: new Date(f.de.getTime() - tamanho), ate: new Date(f.de.getTime()) }, deptos, funis),
  ]);
  return { atual: atual.numeros, anterior: anterior.numeros, por_funil: atual.porFunil, cortado: atual.cortado || anterior.cortado };
}
