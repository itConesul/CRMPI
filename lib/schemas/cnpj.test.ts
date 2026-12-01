import { describe, expect, it } from "vitest";

import { cnpjValido, normalizarCnpj } from "./cnpj";

describe("normalizarCnpj", () => {
  it("tira a pontuação da máscara e sobe as letras", () => {
    expect(normalizarCnpj(" 12.abc.345/01de-35 ")).toBe("12ABC34501DE35");
  });

  it("não apaga caractere que não é da máscara: ele tem de reprovar depois", () => {
    expect(normalizarCnpj("12345678000195;")).toBe("12345678000195;");
  });
});

describe("cnpjValido", () => {
  it.each([
    // Exemplo de cálculo da publicação da Receita (pergunta 14).
    "12ABC34501DE35",
    // Exemplo numérico da mesma publicação (pergunta 17).
    "12345678000195",
    // Resto menor que 2 nos dois dígitos: o dígito é 0.
    "00000000000191",
  ])("aceita %s", (cnpj) => {
    expect(cnpjValido(cnpj)).toBe(true);
  });

  it.each([
    ["primeiro dígito errado", "12ABC34501DE45"],
    ["segundo dígito errado", "12ABC34501DE36"],
    ["todos iguais", "00000000000000"],
    ["curto", "1234567800019"],
    ["longo", "123456780001955"],
    ["letra no dígito verificador", "12ABC34501DE3A"],
    ["pontuação não normalizada", "12.345.678/0001-95"],
    ["minúscula não normalizada", "12abc34501de35"],
    ["vazio", ""],
  ])("recusa %s", (_nome, cnpj) => {
    expect(cnpjValido(cnpj)).toBe(false);
  });
});
