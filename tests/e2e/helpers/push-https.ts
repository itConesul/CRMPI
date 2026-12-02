/**
 * Peças do e2e do push (#120, CA-6): o certificado do serviço de push de mentira, as portas e a
 * inscrição de aparelho falsa.
 *
 * O `web-push` só fala HTTPS, e o processo do app só confia em certificado autoassinado se subir com
 * `NODE_EXTRA_CA_CERTS` (a sonda T0 mediu os dois lados: sem a variável, `DEPTH_ZERO_SELF_SIGNED_CERT` e o
 * receiver não recebe nada). O certificado precisa existir ANTES de o servidor do app subir, e o Playwright
 * sobe o `webServer` antes de qualquer `globalSetup`: por isso quem o gera é o `playwright.config.ts`,
 * ao carregar, e não a spec.
 */
import { execFileSync } from "node:child_process";
import { createECDH, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** Onde o serviço de push de mentira escuta. Tem de estar em `PUSH_ENDPOINT_HOSTS_EXTRA` do app de push. */
export const PORTA_DO_RECEIVER = 8443;
export const HOST_DO_RECEIVER = `127.0.0.1:${PORTA_DO_RECEIVER}`;

/** O segundo servidor do app (o que tem VAPID). O principal, sem VAPID, segue provando a tela "sem chaves". */
export const PORTA_DO_APP_DE_PUSH = process.env.E2E_PUSH_PORT ?? "3002";

const PASTA = path.join(os.tmpdir(), "deskcomm-e2e-push");
export const CAMINHO_DO_CERT = path.join(PASTA, "cert.pem");
export const CAMINHO_DA_CHAVE = path.join(PASTA, "key.pem");

/**
 * Gera o par autoassinado para `127.0.0.1`. Sempre regera: dura 2 dias e custa milissegundos, e um arquivo
 * velho de uma rodada anterior é exatamente o tipo de estado que faz um teste passar ou falhar por acaso.
 */
export function gerarCertificadoDoReceiver(): void {
  mkdirSync(PASTA, { recursive: true });
  execFileSync(
    "openssl",
    [
      "req", "-x509", "-newkey", "rsa:2048", "-nodes",
      "-keyout", CAMINHO_DA_CHAVE, "-out", CAMINHO_DO_CERT,
      "-days", "2", "-subj", "/CN=127.0.0.1",
      "-addext", "subjectAltName=IP:127.0.0.1",
    ],
    { stdio: "pipe" },
  );
}

export function lerCertificado(): { cert: Buffer; key: Buffer } {
  return { cert: readFileSync(CAMINHO_DO_CERT), key: readFileSync(CAMINHO_DA_CHAVE) };
}

const b64url = (b: Buffer): string => b.toString("base64url");

/** Chaves de uma inscrição que o `web-push` aceita criptografar para (P-256 não comprimida + 16 bytes de auth). */
export function chavesDeInscricaoFalsa(): { p256dh: string; auth: string } {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { p256dh: b64url(ecdh.getPublicKey()), auth: b64url(randomBytes(16)) };
}
