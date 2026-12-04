/**
 * Um Redis que ACEITA a conexão e nunca responde não pode pendurar o limitador (#122).
 *
 * O login consulta o limitador (`checkRateLimit` e `peekRateLimit`) ANTES de conferir a senha. O cliente era
 * `new Redis({ url, token, retry: false })`, sem `signal`: `retry: false` resolve o Redis INALCANÇÁVEL (falha
 * rápido e cai para a memória), mas não o MUDO, em que a chamada nunca termina e a tela de login fica pendurada.
 * Medido no #121 (`@upstash/redis` 1.38.3): sem `signal`, a chamada seguia pendente aos 8 s contra um servidor
 * mudo; com `signal`, abortou no prazo.
 *
 * Este teste NÃO mocka o cliente: o que se prova é o comportamento do cliente real contra um socket real. O
 * Redis falso de `rate-limit-misconf.test.ts` não enxergaria isto.
 */
import net from "node:net";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const servidor = net.createServer((s) => {
  sockets.push(s); // aceita e fica mudo
  s.on("error", () => undefined);
});
const sockets: net.Socket[] = [];
let porta = 0;

vi.mock("@/lib/env", () => ({
  env: {
    get UPSTASH_REDIS_REST_URL() {
      return `http://127.0.0.1:${porta}`;
    },
    UPSTASH_REDIS_REST_TOKEN: "token-de-teste",
  },
}));

/** Folga sobre o prazo para o timer e o Windows; muito abaixo dos 8 s em que o cliente sem prazo seguia preso. */
const FOLGA_MS = 1500;

beforeAll(async () => {
  await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
  porta = (servidor.address() as net.AddressInfo).port;
});

afterAll(async () => {
  for (const s of sockets) s.destroy();
  await new Promise<void>((r) => servidor.close(() => r()));
});

/**
 * O limitador conta por JANELA (`<bucket>:<floor(Date.now() / (janela))>`, 300 s no login). Cada chamada ao Redis
 * mudo espera o prazo inteiro, então um teste leva vários segundos; se o relógio cruzasse a fronteira da janela
 * no meio dele, a leitura seguinte cairia numa janela nova e devolveria 0 (ou `count: 1`) em vez do que a
 * memória acumulou (~1,5% das rodadas). Congelar só o `Date` no MEIO de uma janela tira o acaso: os timers e o
 * `AbortSignal` do prazo seguem reais, que é o que o teste mede.
 */
const JANELA_MS = 300 * 1000;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"], now: Math.floor(Date.now() / JANELA_MS) * JANELA_MS + JANELA_MS / 2 });
});

afterEach(() => {
  vi.useRealTimers();
});

async function medir<T>(fn: () => Promise<T>): Promise<{ valor: T; ms: number }> {
  const t0 = performance.now();
  const valor = await fn();
  return { valor, ms: performance.now() - t0 };
}

describe("Redis mudo: o limitador expira no prazo e cai para a memória", () => {
  it("o prazo é curto: bem abaixo dos 8 s em que o cliente sem prazo seguia pendente", async () => {
    const { PRAZO_DO_REDIS_MS } = await import("./rate-limit");
    expect(PRAZO_DO_REDIS_MS).toBeGreaterThan(0);
    expect(PRAZO_DO_REDIS_MS).toBeLessThanOrEqual(3000);
  });

  it("`checkRateLimit` responde dentro do prazo, conta na memória, e a SEGUNDA chamada também espera só o prazo (o `signal` é função)", async () => {
    const { checkRateLimit, PRAZO_DO_REDIS_MS } = await import("./rate-limit");

    const primeira = await medir(() => checkRateLimit("auth:login:id:mudo", 5, 300));
    expect(primeira.valor).toMatchObject({ allowed: true, count: 1 });
    expect(primeira.ms).toBeLessThan(PRAZO_DO_REDIS_MS + FOLGA_MS);

    // O cliente é um singleton do módulo. Um `AbortSignal.timeout` fixo já estaria expirado aqui e a segunda
    // chamada voltaria na hora: o que importa é que ela ESPERE o prazo, como a primeira, e conte na memória.
    const segunda = await medir(() => checkRateLimit("auth:login:id:mudo", 5, 300));
    expect(segunda.valor).toMatchObject({ allowed: true, count: 2 });
    expect(segunda.ms).toBeGreaterThanOrEqual(PRAZO_DO_REDIS_MS - 300);
    expect(segunda.ms).toBeLessThan(PRAZO_DO_REDIS_MS + FOLGA_MS);
  }, 15_000);

  it("`peekRateLimit` responde dentro do prazo e devolve o que está na memória (o teto por conta continua valendo)", async () => {
    const { checkRateLimit, peekRateLimit, PRAZO_DO_REDIS_MS } = await import("./rate-limit");

    await checkRateLimit("auth:login:id:vitima-muda", 5, 300);
    await checkRateLimit("auth:login:id:vitima-muda", 5, 300);

    const { valor, ms } = await medir(() => peekRateLimit("auth:login:id:vitima-muda", 300));
    expect(valor).toBe(2);
    expect(ms).toBeLessThan(PRAZO_DO_REDIS_MS + FOLGA_MS);
  }, 15_000);
});
