import { describe, expect, it } from "vitest";

import { faltasDoPagador, type DadosDoPagador } from "./pagador";

const ENDERECO = {
  postal_code: "01310-100",
  street: "Av. Paulista",
  street_number: "1000",
  district: "Bela Vista",
  city: "São Paulo",
  state: "SP",
};

describe("faltasDoPagador", () => {
  it("empresa completa não tem falta (complemento é opcional)", () => {
    const p: DadosDoPagador = { tipo: "empresa", cnpj: "11222333000181", email: "cobranca@acme.com", ...ENDERECO };
    expect(faltasDoPagador(p)).toEqual([]);
  });

  it("contato completo não tem falta; CPF é só presença, nunca o valor", () => {
    const p: DadosDoPagador = { tipo: "contato", cpfPreenchido: true, email: "a@b.com", ...ENDERECO };
    expect(faltasDoPagador(p)).toEqual([]);
  });

  it("empresa sem CNPJ, e-mail e endereço lista cada falta com o lugar de corrigir", () => {
    const f = faltasDoPagador({ tipo: "empresa" });
    expect(f.map((x) => x.campo)).toEqual([
      "cnpj", "email", "postal_code", "street", "street_number", "district", "city", "state",
    ]);
    expect(new Set(f.map((x) => x.onde))).toEqual(new Set(["empresa"]));
  });

  it("contato sem CPF aponta o contato", () => {
    const f = faltasDoPagador({ tipo: "contato", email: "a@b.com", ...ENDERECO });
    expect(f).toEqual([expect.objectContaining({ codigo: "pagador_campo_ausente", campo: "cpf", onde: "contato" })]);
  });

  it("CEP precisa de 8 dígitos e e-mail precisa de formato", () => {
    const f = faltasDoPagador({ tipo: "contato", cpfPreenchido: true, email: "sem-arroba", ...ENDERECO, postal_code: "123" });
    expect(f.map((x) => x.campo).sort()).toEqual(["email", "postal_code"]);
  });

  it("a lista de faltas nunca carrega o valor dos dados", () => {
    const f = faltasDoPagador({ tipo: "contato", cpfPreenchido: false, email: "x@y", ...ENDERECO, postal_code: "9999" });
    expect(JSON.stringify(f)).not.toContain("9999");
    expect(JSON.stringify(f)).not.toContain("x@y");
  });
});
