/**
 * Um banco de mentira que FILTRA de verdade.
 *
 * Os dublês de `supabase-js` do repo costumam devolver o que o teste mandou, qualquer que seja o filtro. Para provar que
 * o código pede `revoked_at is null` ou `organization_id = X`, o dublê tem de aplicar o filtro: senão tirar a linha do
 * código não muda o resultado e o teste passa com o defeito.
 *
 * Cobre só o que os testes usam: `select`, `order` (sem ordenar), `upsert` (só acrescenta), `eq`, `is`, `in`, `delete`, `maybeSingle`, `single`, e `await` direto. Registra
 * cada operação, para o teste afirmar QUAL cliente tocou QUAL tabela e com QUE filtros.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type Linha = Record<string, unknown>;

export interface Filtro {
  tipo: "eq" | "is" | "in";
  coluna: string;
  valor: unknown;
}

export interface Operacao {
  tabela: string;
  op: "select" | "delete" | "upsert";
  filtros: Filtro[];
}

export interface BancoEmMemoria {
  tabelas: Record<string, Linha[]>;
  operacoes: Operacao[];
  /** `erros.tabela = "mensagem"` faz toda leitura ou escrita naquela tabela falhar. */
  erros: Record<string, string>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (tabela: string) => any;
}

function casa(linha: Linha, f: Filtro): boolean {
  const v = linha[f.coluna];
  if (f.tipo === "is") return (v ?? null) === f.valor;
  if (f.tipo === "in") return (f.valor as unknown[]).includes(v);
  return v === f.valor;
}

/** Também se passa por `SupabaseClient`: o código sob teste só chama `.from(...)`, e é isso que o dublê implementa. */
export function criarBanco(
  tabelas: Record<string, Linha[]>,
  erros: Record<string, string> = {},
): BancoEmMemoria & SupabaseClient {
  const banco: BancoEmMemoria = {
    tabelas: Object.fromEntries(Object.entries(tabelas).map(([t, l]) => [t, [...l]])),
    operacoes: [],
    erros: { ...erros },
    from(tabela: string) {
      const filtros: Filtro[] = [];
      let op: "select" | "delete" | "upsert" = "select";
      let novas: Linha[] = [];

      const resolver = (unico: boolean) => {
        banco.operacoes.push({ tabela, op, filtros: [...filtros] });
        const msg = banco.erros[tabela];
        if (msg) return { data: null, error: { message: msg } };
        const todas = banco.tabelas[tabela] ?? [];
        const alvo = todas.filter((l) => filtros.every((f) => casa(l, f)));
        if (op === "upsert") {
          banco.tabelas[tabela] = [...todas, ...novas];
          return { data: null, error: null };
        }
        if (op === "delete") {
          banco.tabelas[tabela] = todas.filter((l) => !alvo.includes(l));
          return { data: null, error: null };
        }
        return { data: unico ? (alvo[0] ?? null) : alvo, error: null };
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cadeia: any = {
        select: () => cadeia,
        order: () => cadeia,
        upsert: (linhas: Linha[]) => {
          op = "upsert";
          novas = linhas;
          return cadeia;
        },
        delete: () => {
          op = "delete";
          return cadeia;
        },
        eq: (coluna: string, valor: unknown) => (filtros.push({ tipo: "eq", coluna, valor }), cadeia),
        is: (coluna: string, valor: unknown) => (filtros.push({ tipo: "is", coluna, valor }), cadeia),
        in: (coluna: string, valor: unknown[]) => (filtros.push({ tipo: "in", coluna, valor }), cadeia),
        maybeSingle: async () => resolver(true),
        single: async () => resolver(true),
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
          Promise.resolve(resolver(false)).then(res, rej),
      };
      return cadeia;
    },
  };
  return banco as BancoEmMemoria & SupabaseClient;
}
