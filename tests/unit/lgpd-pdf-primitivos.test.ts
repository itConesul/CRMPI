/**
 * #262 — o `pdf-renderer` não importa o @react-pdf por valor (o worker, sob `tsx`/CJS, não resolve o subpath
 * `./en-us` do `@react-pdf/hyphenate`). Em troca ele repete os quatro primitivos, que são constantes de texto da
 * biblioteca. Este teste é o que impede a cópia de divergir: se uma atualização do @react-pdf mudar um valor, o
 * PDF sairia vazio em silêncio, e é aqui que isso aparece.
 */
import * as RP from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";

import { PRIMITIVOS_PDF } from "@/lib/lgpd/pdf-renderer";

describe("pdf-renderer · primitivos copiados do @react-pdf (#262)", () => {
  it.each(Object.entries(PRIMITIVOS_PDF))("%s é igual ao da biblioteca", (nome, valor) => {
    expect((RP as unknown as Record<string, unknown>)[nome]).toBe(valor);
  });

  it("StyleSheet.create devolve o próprio objeto (por isso o módulo não precisa dele)", () => {
    const estilos = { a: { padding: 1 } };
    expect(RP.StyleSheet.create(estilos)).toBe(estilos);
  });
});
