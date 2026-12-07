import { describe, expect, it } from "vitest";

import { acaoDeEscritaNoCpf, podeNoCpf, type AcaoDeCpf } from "./cpf-papeis";

const ACOES: AcaoDeCpf[] = ["ver_mascara", "revelar", "informar", "trocar", "apagar"];

// A tabela da spec 264 §2.3 (Q5), uma linha por papel.
const TABELA: Record<string, Record<AcaoDeCpf, boolean>> = {
  viewer: { ver_mascara: false, revelar: false, informar: false, trocar: false, apagar: false },
  agent: { ver_mascara: true, revelar: false, informar: true, trocar: false, apagar: false },
  manager: { ver_mascara: true, revelar: true, informar: true, trocar: true, apagar: true },
  admin: { ver_mascara: true, revelar: true, informar: true, trocar: true, apagar: true },
};

describe("matriz de papéis do CPF", () => {
  for (const [papel, esperado] of Object.entries(TABELA)) {
    for (const acao of ACOES) {
      it(`${papel} · ${acao} → ${esperado[acao]}`, () => {
        expect(podeNoCpf(papel, acao)).toBe(esperado[acao]);
      });
    }
  }

  it("papel ausente ou desconhecido não pode nada (falha fechada)", () => {
    for (const p of [undefined, null, "", "root"]) {
      for (const a of ACOES) expect(podeNoCpf(p, a)).toBe(false);
    }
  });

  it("ai_operator só vê a máscara: o rank dele fica entre agent e manager mas ele não herda o de manager", () => {
    expect(podeNoCpf("ai_operator", "ver_mascara")).toBe(true);
    for (const a of ["revelar", "informar", "trocar", "apagar"] as const) {
      expect(podeNoCpf("ai_operator", a)).toBe(false);
    }
  });

  it("a ação de escrita depende de o contato já ter CPF", () => {
    expect(acaoDeEscritaNoCpf(false, "52998224725")).toBe("informar");
    expect(acaoDeEscritaNoCpf(true, "52998224725")).toBe("trocar");
    expect(acaoDeEscritaNoCpf(true, null)).toBe("apagar");
  });
});
