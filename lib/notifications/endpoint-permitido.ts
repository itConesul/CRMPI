/**
 * Para onde o servidor aceita enviar Web Push.
 *
 * O `endpoint` chega do navegador e o servidor faz um POST nele. Aceitar
 * qualquer URL deixaria o remetente escolher o host. Por isso é uma LISTA, e
 * não um bloqueio de endereços internos: os serviços de push são poucos.
 *
 * A mesma função vale na gravação (rota) e no envio (linhas já gravadas).
 */

/** Hostname exato. */
const HOSTS = ["fcm.googleapis.com"];
/** Sufixo, sempre com o ponto na frente. */
const SUFIXOS = [".push.services.mozilla.com", ".notify.windows.com", ".push.apple.com"];

/**
 * Só ASCII visível, sem barra invertida, e autoridade sem `@` nem `%`. A
 * biblioteca de envio lê a URL com outro parser (`url.parse`); o que não tem
 * essas formas é lido igual pelos dois.
 */
const FORMA = /^https:\/\/([a-z0-9.-]+)(?::\d{1,5})?\/[\x21-\x5b\x5d-\x7e]*$/i;

/**
 * Devolve o endereço normalizado, que é o que se grava e se usa, ou `null`.
 *
 * `extras` é `PUSH_ENDPOINT_HOSTS_EXTRA`: `host` ou `host:porta`, separados por
 * vírgula. Porta diferente de 443 só passa se estiver escrita ali.
 */
export function endpointPermitido(endpoint: string, extras: string): string | null {
  const forma = FORMA.exec(endpoint);
  if (!forma) return null;

  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (url.hostname !== forma[1]!.toLowerCase()) return null;

  const { hostname, port } = url; // `port` é "" na porta padrão
  const conhecido =
    port === "" && (HOSTS.includes(hostname) || SUFIXOS.some((s) => hostname.endsWith(s)));
  if (conhecido) return url.href;

  const doOperador = extras
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .includes(port === "" ? hostname : `${hostname}:${port}`);
  return doOperador ? url.href : null;
}

/** O que pode ir ao log: o hostname, nunca o caminho, que carrega o token. */
export function hostParaLog(endpoint: string): string {
  try {
    return new URL(endpoint).hostname;
  } catch {
    return "invalido";
  }
}
