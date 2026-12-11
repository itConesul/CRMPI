/**
 * Parcelas do faturamento: texto, uma por linha — `DD/MM/AAAA - valor - PIX|BOLETO`.
 *
 * Valor em pt-BR (`1.500,00`) convertido para CENTAVOS INTEIROS, sem float: a soma das
 * parcelas é comparada ao valor total e `0,10 + 0,20` tem de dar exatamente 30.
 * Valor ambíguo (`1.500`, `1,5`) é recusado em vez de adivinhado.
 */
export const FORMAS_DE_PAGAMENTO = ["PIX", "BOLETO"] as const;
export type FormaDePagamento = (typeof FORMAS_DE_PAGAMENTO)[number];

export interface Parcela {
  /** 1-based, contando só as linhas não vazias. */
  linha: number;
  /** ISO `AAAA-MM-DD`. */
  data: string;
  centavos: number;
  forma: FormaDePagamento;
}

export type CodigoDeErroDeParcela =
  | "parcelas_malformada"
  | "parcelas_data_invalida"
  | "parcelas_valor_invalido"
  | "parcelas_forma_invalida";

export interface ErroDeParcela {
  linha: number;
  codigo: CodigoDeErroDeParcela;
}

const SEPARADOR = /\s+[-–—]\s+/;
const DATA = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const VALOR = /^(?:\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d+)$/;

function dataReal(dia: number, mes: number, ano: number): boolean {
  if (mes < 1 || mes > 12 || dia < 1 || ano < 1900) return false;
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

function paraCentavos(texto: string): number | null {
  if (!VALOR.test(texto)) return null;
  const [inteiro = "", dec = "00"] = texto.replace(/\./g, "").split(",");
  if (inteiro.length > 12) return null;
  const centavos = Number(inteiro) * 100 + Number(dec);
  return Number.isSafeInteger(centavos) && centavos > 0 ? centavos : null;
}

export function parseParcelas(texto: string): { parcelas: Parcela[]; erros: ErroDeParcela[] } {
  const parcelas: Parcela[] = [];
  const erros: ErroDeParcela[] = [];
  let linha = 0;
  for (const bruta of texto.split(/\r?\n/)) {
    const crua = bruta.trim();
    if (!crua) continue;
    linha += 1;
    const partes = crua.split(SEPARADOR);
    if (partes.length !== 3) {
      erros.push({ linha, codigo: "parcelas_malformada" });
      continue;
    }
    const [dataTxt = "", valorTxt = "", formaTxt = ""] = partes.map((p) => p.trim());
    const m = DATA.exec(dataTxt);
    if (!m || !dataReal(Number(m[1]), Number(m[2]), Number(m[3]))) {
      erros.push({ linha, codigo: "parcelas_data_invalida" });
      continue;
    }
    const centavos = paraCentavos(valorTxt);
    if (centavos === null) {
      erros.push({ linha, codigo: "parcelas_valor_invalido" });
      continue;
    }
    const forma = formaTxt.toUpperCase();
    if (!(FORMAS_DE_PAGAMENTO as readonly string[]).includes(forma)) {
      erros.push({ linha, codigo: "parcelas_forma_invalida" });
      continue;
    }
    parcelas.push({ linha, data: `${m[3]}-${m[2]}-${m[1]}`, centavos, forma: forma as FormaDePagamento });
  }
  return { parcelas, erros };
}

export function somaEmCentavos(parcelas: readonly Parcela[]): number {
  return parcelas.reduce((total, p) => total + p.centavos, 0);
}
