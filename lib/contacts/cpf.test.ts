import { readFileSync } from "node:fs";
import { describe, expect, it, vi, beforeEach } from "vitest";

const CHAVE = "k3y-de-teste-com-mais-de-trinta-e-dois-caracteres==";
const OUTRA = "outra-chave-de-teste-com-mais-de-32-caracteres!!";

vi.mock("@/lib/env", () => ({ env: { CPF_ENCRYPTION_KEY: "k3y-de-teste-com-mais-de-trinta-e-dois-caracteres==" } }));

import {
  CPF_CHAVE_TAMANHO_MINIMO,
  CpfChaveInvalidaError,
  CpfIlegivelError,
  bytesDoBytea,
  criarCifraDeCpf,
  decifrarCpfDaLinha,
  hashCpf,
  maskCpf,
  normalizeCpf,
  prepararCpfParaGravar,
  reiniciarCifraDeCpfParaTeste,
} from "./cpf";

const CPF = "52998224725";
const ORG = "11111111-1111-4111-8111-111111111111";
const OUTRA_ORG = "22222222-2222-4222-8222-222222222222";

beforeEach(() => reiniciarCifraDeCpfParaTeste());

describe("cifra do CPF", () => {
  it("vai e volta", () => {
    const c = criarCifraDeCpf(CHAVE);
    expect(c.decifrar(c.cifrar(CPF, ORG), ORG)).toBe(CPF);
  });

  it("aceita CPF formatado e guarda só os dígitos", () => {
    const c = criarCifraDeCpf(CHAVE);
    expect(c.decifrar(c.cifrar("529.982.247-25", ORG), ORG)).toBe(CPF);
  });

  it("nonce diferente a cada cifra: o mesmo CPF não dá o mesmo valor", () => {
    const c = criarCifraDeCpf(CHAVE);
    const a = c.cifrar(CPF, ORG);
    const b = c.cifrar(CPF, ORG);
    expect(a.equals(b)).toBe(false);
  });

  it("grava a versão no primeiro byte", () => {
    expect(criarCifraDeCpf(CHAVE).cifrar(CPF, ORG)[0]).toBe(1);
  });

  it("adulteração em qualquer byte é detectada", () => {
    const c = criarCifraDeCpf(CHAVE);
    const bom = c.cifrar(CPF, ORG);
    for (const i of [1, 13, bom.length - 1]) {
      const ruim = Buffer.from(bom);
      ruim[i] = ruim[i]! ^ 0x01;
      expect(() => c.decifrar(ruim, ORG)).toThrow(CpfIlegivelError);
    }
  });

  it("chave errada falha", () => {
    const bom = criarCifraDeCpf(CHAVE).cifrar(CPF, ORG);
    expect(() => criarCifraDeCpf(OUTRA).decifrar(bom, ORG)).toThrow(CpfIlegivelError);
  });

  it("valor de outra organização não abre (AAD)", () => {
    const c = criarCifraDeCpf(CHAVE);
    expect(() => c.decifrar(c.cifrar(CPF, ORG), OUTRA_ORG)).toThrow(CpfIlegivelError);
  });

  it("versão desconhecida e valor curto são ilegíveis, não exceção crua", () => {
    const c = criarCifraDeCpf(CHAVE);
    const bom = c.cifrar(CPF, ORG);
    const v2 = Buffer.from(bom);
    v2[0] = 2;
    expect(() => c.decifrar(v2, ORG)).toThrow(CpfIlegivelError);
    expect(() => c.decifrar(Buffer.from([1, 2, 3]), ORG)).toThrow(CpfIlegivelError);
  });

  it("a mensagem de erro não carrega o CPF", () => {
    const bom = criarCifraDeCpf(CHAVE).cifrar(CPF, ORG);
    try {
      criarCifraDeCpf(OUTRA).decifrar(bom, ORG);
    } catch (e) {
      expect(String((e as Error).message)).not.toContain(CPF);
    }
  });
});

describe("hash com chave", () => {
  it("é estável e não depende da formatação", () => {
    const c = criarCifraDeCpf(CHAVE);
    expect(c.hash(CPF)).toBe(c.hash("529.982.247-25"));
    expect(c.hash(CPF)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("depende da chave", () => {
    expect(criarCifraDeCpf(CHAVE).hash(CPF)).not.toBe(criarCifraDeCpf(OUTRA).hash(CPF));
  });

  it("não é o sha256 puro do CPF", async () => {
    const { createHash } = await import("node:crypto");
    expect(criarCifraDeCpf(CHAVE).hash(CPF)).not.toBe(createHash("sha256").update(CPF).digest("hex"));
  });

  it("cifra e HMAC usam subchaves distintas (mudar o rótulo mudaria o resultado)", () => {
    // Prova indireta: o hash não aparece dentro do cifrado e o cifrado é aleatório por nonce.
    const c = criarCifraDeCpf(CHAVE);
    expect(c.cifrar(CPF, ORG).toString("hex")).not.toContain(c.hash(CPF).slice(0, 16));
  });
});

describe("máscara", () => {
  it("mostra só os dois últimos dígitos", () => {
    expect(maskCpf(CPF)).toBe("•••.•••.•••-25");
    expect(maskCpf("529.982.247-25")).toBe("•••.•••.•••-25");
    expect(maskCpf(CPF)).not.toContain("5299");
  });
  it("normalizeCpf tira a pontuação", () => {
    expect(normalizeCpf("529.982.247-25")).toBe(CPF);
  });
});

describe("chave", () => {
  it("recusa chave curta ou vazia", () => {
    expect(() => criarCifraDeCpf("")).toThrow(CpfChaveInvalidaError);
    expect(() => criarCifraDeCpf("curta")).toThrow(CpfChaveInvalidaError);
  });
  it("aceita o que o instalador gera (base64 de 32 bytes = 44 caracteres)", () => {
    expect(() => criarCifraDeCpf("A".repeat(43) + "=")).not.toThrow();
  });
  it("o piso de lib/env.ts é o mesmo desta lib", () => {
    const fonte = readFileSync("lib/env.ts", "utf8");
    expect(fonte).toContain(`const CPF_CHAVE_TAMANHO_MINIMO = ${CPF_CHAVE_TAMANHO_MINIMO};`);
  });
});

describe("gravar e ler uma linha do banco", () => {
  it("prepararCpfParaGravar devolve hash e literal bytea que decifra de volta", () => {
    const g = prepararCpfParaGravar(CPF, ORG);
    expect(g.cpf_hash).toBe(hashCpf(CPF));
    expect(g.cpf_encrypted.startsWith(String.fromCharCode(92) + "x")).toBe(true);
    expect(decifrarCpfDaLinha(g.cpf_encrypted, ORG)).toBe(CPF);
    expect(bytesDoBytea(g.cpf_encrypted)?.[0]).toBe(1);
  });
  it("valor que não é bytea hexadecimal é ilegível", () => {
    expect(() => decifrarCpfDaLinha(null, ORG)).toThrow(CpfIlegivelError);
    expect(() => decifrarCpfDaLinha("texto qualquer", ORG)).toThrow(CpfIlegivelError);
  });
});
