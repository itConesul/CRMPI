/**
 * CNPJ numérico e alfanumérico (#171).
 *
 * Regra conferida na publicação da Receita Federal "CNPJ alfanumérico — Perguntas e respostas",
 * pergunta 14: 12 posições com 0-9 e A-Z (todas as 26 letras) e 2 dígitos verificadores em módulo 11,
 * em que cada caractere vale o código ASCII menos 48. Nos numéricos o resultado não muda.
 *
 * A publicação não diz o que fazer com resto 0 ou 1; vale a regra numérica de sempre (dígito 0), já que
 * os dígitos dos CNPJs existentes continuam válidos (pergunta 15).
 */

const FORMATO = /^[0-9A-Z]{12}[0-9]{2}$/;
const PESOS = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

/** Forma gravada no banco: sem a máscara `XX.XXX.XXX/XXXX-XX` e em maiúsculas. */
export function normalizarCnpj(valor: string): string {
  return valor.replace(/[.\/\-\s]/g, "").toUpperCase();
}

function digito(base: string): number {
  const pesos = PESOS.slice(PESOS.length - base.length);
  const soma = pesos.reduce((acc, peso, i) => acc + (base.charCodeAt(i) - 48) * peso, 0);
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

/** Recebe o valor JÁ normalizado. */
export function cnpjValido(cnpj: string): boolean {
  if (!FORMATO.test(cnpj) || /^(.)\1{13}$/.test(cnpj)) return false;
  const base = cnpj.slice(0, 12);
  const primeiro = digito(base);
  const segundo = digito(`${base}${primeiro}`);
  return cnpj.slice(12) === `${primeiro}${segundo}`;
}
