/**
 * CPF: normalização, cifra, hash com chave e máscara.
 *
 * ## Onde a cifra mora
 *
 * No SERVIDOR DA APLICAÇÃO (Node `crypto`), com a `CPF_ENCRYPTION_KEY` que o
 * instalador já gera. Antes isto chamava uma RPC `encrypt_cpf` que nunca existiu
 * no banco (nem no `baseline.sql`, nem em migration): a chamada falhava, o
 * `console.warn` engolia o erro, o INSERT seguia só com o hash e o CHECK
 * `contacts_cpf_consistency` (cifrado e hash juntos) recusava a linha. A chave
 * também não entra no banco: não aparece em dump, em log de query nem na
 * réplica.
 *
 * ## Duas subchaves, uma chave
 *
 * Cifra e HMAC NÃO usam a chave crua: cada uma recebe uma subchave própria,
 * derivada por HKDF-SHA256 da `CPF_ENCRYPTION_KEY` com um rótulo diferente.
 * O IKM é o texto da variável como bytes UTF-8 — sem tentar decodificar base64 —,
 * então o formato da chave (base64, hex, frase) não importa e uma instalação
 * antiga continua valendo.
 *
 * ## Formato de `cpf_encrypted`
 *
 *   versão(1) ‖ nonce(12) ‖ texto cifrado ‖ tag(16)      — AES-256-GCM
 *
 * O primeiro byte é a VERSÃO DA CHAVE/ESQUEMA. Hoje só existe a 1. Quando a
 * chave for rotacionada, a versão nova entra aqui e as linhas antigas continuam
 * decifráveis até serem regravadas. O AAD amarra o texto cifrado à organização:
 * um valor copiado para o contato de outra organização não decifra.
 *
 * ## O que NUNCA sai daqui
 *
 * O CPF em claro só existe no retorno de `decifrarCpfDaLinha`, que as rotas
 * chamam depois de checar papel e motivo e gravar a auditoria. Nada neste
 * módulo escreve em log, e as mensagens de erro não carregam o valor.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from "node:crypto";

import { env } from "@/lib/env";

export const VERSAO_DO_CIFRADO = 1;
const TAMANHO_DO_NONCE = 12;
const TAMANHO_DA_TAG = 16;
/** Piso do comprimento da chave; a validação de startup em `lib/env.ts` usa o mesmo número. */
export const CPF_CHAVE_TAMANHO_MINIMO = 32;
// (o mesmo valor está em `lib/env.ts`, que este módulo importa; `cpf.test.ts` confere que não divergem)

const SAL = Buffer.from("contacts/cpf/hkdf-v1", "utf8");

export class CpfChaveInvalidaError extends Error {
  constructor(motivo: string) {
    super(motivo);
    this.name = "CpfChaveInvalidaError";
  }
}

/** O valor guardado não é decifrável com esta chave: formato desconhecido, adulterado ou chave trocada. */
export class CpfIlegivelError extends Error {
  constructor() {
    super("CPF cifrado ilegível com a chave desta instalação.");
    this.name = "CpfIlegivelError";
  }
}

export function normalizeCpf(raw: string): string {
  return raw.replace(/\D/g, "");
}

/** `52998224725` → `•••.•••.•••-25`. Só os dois últimos dígitos, que são os verificadores. */
export function maskCpf(raw: string): string {
  const d = normalizeCpf(raw);
  return `•••.•••.•••-${d.slice(-2)}`;
}

export interface CifraDeCpf {
  /** Cifra os 11 dígitos. `organizationId` entra como AAD. */
  cifrar(cpf: string, organizationId: string): Buffer;
  decifrar(cifrado: Buffer, organizationId: string): string;
  /** HMAC-SHA256 hex do CPF normalizado: o que o índice único e a busca comparam. */
  hash(cpf: string): string;
}

function subchave(chave: string, rotulo: string): Buffer {
  return Buffer.from(
    hkdfSync("sha256", Buffer.from(chave, "utf8"), SAL, Buffer.from(rotulo, "utf8"), 32),
  );
}

export function criarCifraDeCpf(chave: string): CifraDeCpf {
  if (typeof chave !== "string" || chave.length < CPF_CHAVE_TAMANHO_MINIMO) {
    throw new CpfChaveInvalidaError(
      `CPF_ENCRYPTION_KEY ausente ou curta demais (mínimo ${CPF_CHAVE_TAMANHO_MINIMO} caracteres). ` +
        "Gere com: openssl rand -base64 32",
    );
  }
  const chaveDeCifra = subchave(chave, "cifra-v1");
  const chaveDoHmac = subchave(chave, "hmac-v1");
  const aad = (org: string) => Buffer.from(`cpf:v${VERSAO_DO_CIFRADO}:${org}`, "utf8");

  return {
    cifrar(cpf, organizationId) {
      const nonce = randomBytes(TAMANHO_DO_NONCE);
      const c = createCipheriv("aes-256-gcm", chaveDeCifra, nonce);
      c.setAAD(aad(organizationId));
      const texto = Buffer.concat([c.update(normalizeCpf(cpf), "utf8"), c.final()]);
      return Buffer.concat([Buffer.from([VERSAO_DO_CIFRADO]), nonce, texto, c.getAuthTag()]);
    },
    decifrar(cifrado, organizationId) {
      if (
        cifrado.length < 1 + TAMANHO_DO_NONCE + TAMANHO_DA_TAG + 1 ||
        cifrado[0] !== VERSAO_DO_CIFRADO
      ) {
        throw new CpfIlegivelError();
      }
      const nonce = cifrado.subarray(1, 1 + TAMANHO_DO_NONCE);
      const tag = cifrado.subarray(cifrado.length - TAMANHO_DA_TAG);
      const texto = cifrado.subarray(1 + TAMANHO_DO_NONCE, cifrado.length - TAMANHO_DA_TAG);
      try {
        const d = createDecipheriv("aes-256-gcm", chaveDeCifra, nonce);
        d.setAAD(aad(organizationId));
        d.setAuthTag(tag);
        return Buffer.concat([d.update(texto), d.final()]).toString("utf8");
      } catch {
        throw new CpfIlegivelError();
      }
    },
    hash(cpf) {
      return createHmac("sha256", chaveDoHmac).update(normalizeCpf(cpf)).digest("hex");
    },
  };
}

let cifraDaInstalacao: CifraDeCpf | null = null;

/** A cifra com a chave do `.env`. Lança `CpfChaveInvalidaError` se a chave faltar ou for curta. */
export function cifraDeCpf(): CifraDeCpf {
  cifraDaInstalacao ??= criarCifraDeCpf(env.CPF_ENCRYPTION_KEY);
  return cifraDaInstalacao;
}

/** Só para testes: descarta a cifra em cache. */
export function reiniciarCifraDeCpfParaTeste(): void {
  cifraDaInstalacao = null;
}

/** HMAC do CPF com a chave da instalação (o que vai em `contacts.cpf_hash`). */
export function hashCpf(raw: string): string {
  return cifraDeCpf().hash(raw);
}

export interface CpfParaGravar {
  cpf_hash: string;
  /** Literal `bytea` em hexadecimal, no formato que o PostgREST aceita. */
  cpf_encrypted: string;
}

/** Os dois valores que o CHECK `contacts_cpf_consistency` exige juntos. */
export function prepararCpfParaGravar(raw: string, organizationId: string): CpfParaGravar {
  const cifra = cifraDeCpf();
  return {
    cpf_hash: cifra.hash(raw),
    cpf_encrypted: `${PREFIXO_BYTEA}${cifra.cifrar(raw, organizationId).toString("hex")}`,
  };
}

/** Barra invertida + `x`: o prefixo do literal `bytea` em hexadecimal. */
const PREFIXO_BYTEA = String.fromCharCode(92) + "x";

/** O PostgREST devolve `bytea` como `\x…` em hexadecimal. */
export function bytesDoBytea(valor: unknown): Buffer | null {
  if (typeof valor !== "string" || !valor.startsWith(PREFIXO_BYTEA)) return null;
  return Buffer.from(valor.slice(2), "hex");
}

/** Decifra o `cpf_encrypted` de uma linha. Lança `CpfIlegivelError` se não der. */
export function decifrarCpfDaLinha(cpfEncrypted: unknown, organizationId: string): string {
  const bytes = bytesDoBytea(cpfEncrypted);
  if (!bytes) throw new CpfIlegivelError();
  return cifraDeCpf().decifrar(bytes, organizationId);
}
