import { describe, expect, it } from "vitest";

import { parseParcelas, somaEmCentavos } from "./parcelas";

describe("parseParcelas", () => {
  it("lê uma parcela por linha no formato do brief", () => {
    const r = parseParcelas("15/01/2027 - 500,00 - PIX\n15/02/2027 - 1.000,50 - BOLETO");
    expect(r.erros).toEqual([]);
    expect(r.parcelas).toEqual([
      { linha: 1, data: "2027-01-15", centavos: 50000, forma: "PIX" },
      { linha: 2, data: "2027-02-15", centavos: 100050, forma: "BOLETO" },
    ]);
  });

  it("ignora linhas em branco e aceita forma em minúsculas", () => {
    const r = parseParcelas("\n15/01/2027 - 10,00 - pix\n\n");
    expect(r.erros).toEqual([]);
    expect(r.parcelas[0]).toMatchObject({ linha: 1, forma: "PIX" });
  });

  it("aponta a linha de cada erro, sem parar na primeira", () => {
    const r = parseParcelas("31/02/2027 - 10,00 - PIX\nlixo\n15/01/2027 - 1,5 - PIX\n15/01/2027 - 10,00 - CARTAO");
    expect(r.erros.map((e) => [e.linha, e.codigo])).toEqual([
      [1, "parcelas_data_invalida"],
      [2, "parcelas_malformada"],
      [3, "parcelas_valor_invalido"],
      [4, "parcelas_forma_invalida"],
    ]);
    expect(r.parcelas).toEqual([]);
  });

  it("rejeita valor ambíguo como 1.500 e valor zero", () => {
    expect(parseParcelas("15/01/2027 - 1.500 - PIX").erros[0]?.codigo).toBe("parcelas_valor_invalido");
    expect(parseParcelas("15/01/2027 - 0,00 - PIX").erros[0]?.codigo).toBe("parcelas_valor_invalido");
  });
});

describe("somaEmCentavos", () => {
  it("soma em inteiros: 0,10 + 0,20 é exatamente 30 centavos", () => {
    const r = parseParcelas("15/01/2027 - 0,10 - PIX\n15/02/2027 - 0,20 - PIX");
    expect(somaEmCentavos(r.parcelas)).toBe(30);
  });
});
