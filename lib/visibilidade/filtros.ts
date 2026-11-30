/**
 * Traduz a `RegraEfetiva` (dados puros, `regra.ts`) em filtro de CONSULTA: PostgREST para `supabase-js`
 * e fragmento SQL para `pg`. PURO. Nenhum dos dois reimplementa a regra: só leem a estrutura, e é isso
 * que mantém as três formas (predicado, PostgREST, SQL) dando o mesmo conjunto (T3.4, RF-2).
 *
 * Para LISTAR, é aqui que se filtra: na consulta, nunca depois do `select` (RF-3). `meta.total` e
 * `has_more` saem da consulta já filtrada; filtrar depois vaza a contagem e deixa a página curta.
 *
 * **A regra "nada" NUNCA vira "sem filtro".** `filtroPostgrest` devolve `null` só para "tudo"; para "nada"
 * devolve um filtro impossível. Quem confunde os dois entrega a organização inteira a quem não pode ver
 * nada, e é o defeito que a spec mais teme (§3, "Regra nada").
 *
 * Valor que entra numa string de filtro (uuid) é VALIDADO: `.or("...")` é sintaxe, e um id com vírgula ou
 * parêntese viraria condição. No SQL o valor vai sempre em parâmetro posicional, nunca interpolado.
 */
import type { RegraEfetiva } from "./regra";

/** Nomes das colunas no alvo. Em `conversations`: `assigned_to_user_id` e `department_id`. */
export interface AlvoDeColunas {
  assigned: string;
  department: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLUNA = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/i;

function validaAlvo(alvo: AlvoDeColunas): void {
  for (const c of [alvo.assigned, alvo.department]) {
    if (!COLUNA.test(c)) throw new Error(`nome de coluna inválido para o filtro de visibilidade: ${JSON.stringify(c)}`);
  }
}

function validaUuid(v: string, o: string): string {
  if (!UUID.test(v)) throw new Error(`${o} não é um uuid e não pode entrar no filtro de visibilidade: ${JSON.stringify(v)}`);
  return v;
}

/** Um filtro que nenhuma linha satisfaz (e que não é `null`). */
function impossivelPostgrest(a: string): string {
  return `and(${a}.is.null,${a}.not.is.null)`;
}

/**
 * Filtro para `.or(<retorno>)` do supabase-js. `null` = sem filtro (a regra é "tudo").
 * Para uma tabela que herda a visibilidade pela conversa, o chamador usa o recurso embutido
 * (`conversations!inner(...)`) e passa as colunas qualificadas; a sintaxe contra um PostgREST real é a
 * sonda da T0 (R-5) e NÃO é provada por esta função.
 */
export function filtroPostgrest(regra: RegraEfetiva, alvo: AlvoDeColunas): string | null {
  validaAlvo(alvo);
  if (regra.tipo === "tudo") return null;
  if (regra.tipo === "nada") return impossivelPostgrest(alvo.assigned);

  const { assigned: A, department: D } = alvo;
  const alternativas: string[] = [];
  if (regra.donoId !== null) alternativas.push(`${A}.eq.${validaUuid(regra.donoId, "donoId")}`);

  if (regra.modo !== "nada") {
    const condicoes: string[] = [];
    if (regra.modo === "sem_dono") condicoes.push(`${A}.is.null`);
    if (regra.setores !== null) {
      const ids = regra.setores.map((s) => validaUuid(s, "setor"));
      condicoes.push(ids.length === 0 ? `${D}.is.null` : `or(${D}.is.null,${D}.in.(${ids.join(",")}))`);
    }
    // Sem condição nenhuma, "qualquer dono, qualquer setor": é "tudo" (a regra normalizada já o diz).
    if (condicoes.length === 0) return null;
    alternativas.push(condicoes.length === 1 ? (condicoes[0] as string) : `and(${condicoes.join(",")})`);
  }

  if (alternativas.length === 0) return impossivelPostgrest(A);
  // Um único `or(...)` no topo é redundante: o próprio `.or()` já é o OU.
  const unica = alternativas.length === 1 ? (alternativas[0] as string) : null;
  if (unica !== null && unica.startsWith("or(") && unica.endsWith(")")) return unica.slice(3, -1);
  return alternativas.join(",");
}

/**
 * Fragmento para o `WHERE` de uma consulta `pg`, com parâmetros posicionais a partir de `primeiroParam`
 * (a consulta do chamador pode já ter `$1..$n`). Devolve `{ sql, params }`; o chamador concatena
 * `sql` e acrescenta `params` aos seus, na mesma ordem.
 */
export function fragmentoSql(
  regra: RegraEfetiva,
  alvo: AlvoDeColunas,
  primeiroParam: number,
): { sql: string; params: unknown[] } {
  validaAlvo(alvo);
  if (regra.tipo === "tudo") return { sql: "true", params: [] };
  if (regra.tipo === "nada") return { sql: "false", params: [] };

  const { assigned: A, department: D } = alvo;
  const params: unknown[] = [];
  const proximo = (valor: unknown, cast: string): string => {
    params.push(valor);
    return `$${primeiroParam + params.length - 1}::${cast}`;
  };

  const alternativas: string[] = [];
  if (regra.donoId !== null) alternativas.push(`${A} = ${proximo(validaUuid(regra.donoId, "donoId"), "uuid")}`);

  if (regra.modo !== "nada") {
    const condicoes: string[] = [];
    if (regra.modo === "sem_dono") condicoes.push(`${A} is null`);
    if (regra.setores !== null) {
      const ids = regra.setores.map((s) => validaUuid(s, "setor"));
      condicoes.push(`(${D} is null or ${D} = any(${proximo(ids, "uuid[]")}))`);
    }
    if (condicoes.length === 0) return { sql: "true", params: [] };
    alternativas.push(condicoes.length === 1 ? (condicoes[0] as string) : `(${condicoes.join(" and ")})`);
  }

  if (alternativas.length === 0) return { sql: "false", params: [] };
  return { sql: `(${alternativas.join(" or ")})`, params };
}
