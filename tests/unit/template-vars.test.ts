import { describe, expect, it } from "vitest";

import { interpolateTemplate } from "@/lib/inbox/template-vars";

describe("interpolateTemplate", () => {
  it("substitui nome e primeiro_nome", () => {
    expect(interpolateTemplate("Oi {{primeiro_nome}}, tudo bem?", { name: "Rafael Melgaço" })).toBe(
      "Oi Rafael, tudo bem?",
    );
    expect(interpolateTemplate("Falo com {{nome}}?", { name: "Rafael Melgaço" })).toBe(
      "Falo com Rafael Melgaço?",
    );
  });
  it("tolera espaços e case nas chaves", () => {
    expect(interpolateTemplate("Oi {{ Primeiro_Nome }}!", { name: "Ana Paula" })).toBe("Oi Ana!");
  });
  it("sem nome → mantém o literal (não quebra)", () => {
    expect(interpolateTemplate("Oi {{primeiro_nome}}", { name: null })).toBe("Oi {{primeiro_nome}}");
  });
  it("variável desconhecida → mantém o literal", () => {
    expect(interpolateTemplate("Cupom {{codigo}}", { name: "X" })).toBe("Cupom {{codigo}}");
  });
});

describe("variáveis do PRD-05 (spec #71)", () => {
  it("CA-04: substitui as quatro variáveis conhecidas", () => {
    expect(
      interpolateTemplate("{{nome}}|{{nome_cliente}}|{{primeiro_nome}}|{{nome_atendente}}", {
        name: "Ana Souza",
        attendantName: "Bruno Lima",
      }),
    ).toBe("Ana Souza|Ana Souza|Ana|Bruno Lima");
  });
  it("CA-05: atendente sem nome → mantém o literal", () => {
    expect(interpolateTemplate("Aqui é {{nome_atendente}}", { name: "Ana", attendantName: "  " })).toBe(
      "Aqui é {{nome_atendente}}",
    );
  });
});
