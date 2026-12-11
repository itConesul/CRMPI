/**
 * PRD-06 (#72, T4) · CA-10 — a paleta das etiquetas tem contraste conferido. A paleta é a das colunas do funil (uma
 * verdade só), e a cor do texto sai de `frenteDaEtiqueta`, nunca de quem configura: aqui se mede o par que a tela usa.
 */
import { describe, expect, it } from "vitest";

import { PISOS, razaoDeContraste } from "@/lib/branding/contraste";
import {
  CORES_DA_ETIQUETA,
  corDaEtiquetaNaPaleta,
  frenteDaEtiqueta,
  lerMapaDeCores,
} from "@/lib/conversas/cores-da-etiqueta";
import { CORES_DE_ETAPA } from "@/lib/leads/cores-de-etapa";

describe("paleta das etiquetas (CA-10)", () => {
  it("é a paleta do funil — não uma segunda lista", () => {
    expect(CORES_DA_ETIQUETA).toBe(CORES_DE_ETAPA);
  });

  it.each(CORES_DA_ETIQUETA.map((c) => [c.rotulo, c.hex] as const))(
    "%s (%s): o texto usado tem contraste ≥ 4,5:1",
    (_nome, hex) => {
      expect(razaoDeContraste(hex, frenteDaEtiqueta(hex))).toBeGreaterThanOrEqual(PISOS.texto);
    },
  );

  it("cor fora da paleta não é reconhecida; a da paleta é, em qualquer caixa", () => {
    expect(corDaEtiquetaNaPaleta("#ffff00")).toBeNull();
    expect(corDaEtiquetaNaPaleta(null)).toBeNull();
    expect(corDaEtiquetaNaPaleta(CORES_DA_ETIQUETA[1]!.hex.toUpperCase())?.hex).toBe(CORES_DA_ETIQUETA[1]!.hex);
  });
});

describe("lerMapaDeCores nunca lança", () => {
  const azul = CORES_DA_ETIQUETA[1]!.hex;
  it.each([undefined, null, 7, "x", [], [azul]])("entrada torta %j vira {}", (bruto) => {
    expect(lerMapaDeCores(bruto)).toEqual({});
  });
  it("fica só com texto que é cor da paleta, normalizado", () => {
    expect(lerMapaDeCores({ a: azul.toUpperCase(), b: "#123456", c: 1, d: null })).toEqual({ a: azul });
  });
});
