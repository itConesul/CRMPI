import { expect } from "@playwright/test";

/**
 * Prazo único: o relógio começa ANTES da ação que dispara a mudança e todas as
 * asserções seguintes consomem o que sobra dele. Prazos independentes por asserção
 * deixariam o teste passar depois do limite.
 *
 * - `restante(etapa)` FALHA quando o prazo já se esgotou: devolver um piso (1 ms)
 *   deixaria a última asserção passar se o contador já tivesse atualizado. (E
 *   `timeout: 0` no Playwright significa "sem limite", então zero nunca é devolvido.)
 * - `conferir()` vai DEPOIS da última asserção: o tempo total desde o início tem de
 *   caber no prazo, mesmo que cada etapa tenha passado dentro do seu pedaço.
 */
export function prazoAPartirDeAgora(totalMs: number, nome: string) {
  const inicio = Date.now();
  const limite = inicio + totalMs;
  return {
    restante(etapa: string): number {
      const resta = limite - Date.now();
      if (resta <= 0) {
        throw new Error(
          `${nome}: o prazo de ${totalMs} ms esgotou antes de "${etapa}" (${Date.now() - inicio} ms desde o início)`,
        );
      }
      return resta;
    },
    conferir(): number {
      const gasto = Date.now() - inicio;
      expect(gasto, `${nome}: tempo total desde a ação`).toBeLessThanOrEqual(totalMs);
      return gasto;
    },
  };
}
