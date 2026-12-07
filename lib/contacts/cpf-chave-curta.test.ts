/**
 * Chave curta em produção (revisão do #266): o app sobe e só avisa no boot, então a LEITURA do contato
 * não pode virar 500 — o CPF aparece como "não abre" e o resto da ficha segue.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { CPF_ENCRYPTION_KEY: "curta" } }));

import { criarCifraDeCpf } from "@/lib/contacts/cpf";
import { mascaraParaOPapel } from "@/lib/contacts/cpf-no-contato";

const ORG = "11111111-1111-4111-8111-111111111111";

describe("mascaraParaOPapel com a chave da instalação curta", () => {
  it("devolve cpf_unreadable em vez de lançar", () => {
    const boa = criarCifraDeCpf("k3y-de-teste-com-mais-de-trinta-e-dois-caracteres==");
    const linha = {
      cpf_hash: "h",
      cpf_encrypted: String.fromCharCode(92) + "x" + boa.cifrar("52998224725", ORG).toString("hex"),
    };
    expect(mascaraParaOPapel("manager", ORG, linha)).toEqual({ cpf_masked: null, cpf_unreadable: true });
  });
});
