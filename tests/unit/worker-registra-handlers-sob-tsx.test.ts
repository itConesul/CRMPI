/**
 * #262 — o dreno em processo do worker ficava desligado em toda instalação: `register-handlers` puxa o
 * `pdf-renderer`, e o `import` estático do @react-pdf virava `require` sob `tsx`, que não resolve
 * `@react-pdf/hyphenate/en-us` (só declara a condição `import`). O sintoma é o aviso
 * "event-log drain OFF" no boot.
 *
 * Só um processo `tsx` de verdade reproduz isto: o Vitest e o Next resolvem pelo caminho ESM e passam mesmo com o
 * defeito (foi assim que o 2.1.0 saiu). Por isso o teste sobe o `tsx` e exige que `ensureHandlersRegistered()` rode.
 *
 * CUSTO, dito aqui de propósito: este arquivo cria um processo `pnpm exec tsx` de verdade (segundos de boot, timeout de
 * 2 min) e depende de `pnpm` no PATH. É o único jeito de reproduzir o defeito — qualquer coisa em-processo passa
 * mesmo com ele —, então o custo vale. O diretório temporário nasce no `beforeAll` e o padrão `.tmp-worker-tsx-*`
 * está no `.gitignore`, para um processo interrompido não deixar lixo na árvore.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const raiz = process.cwd();
// Dentro da raiz (e não em os.tmpdir()) porque o alias `@/` do tsconfig só vale a partir dela.
let dir = "";
beforeAll(() => {
  dir = mkdtempSync(join(raiz, ".tmp-worker-tsx-"));
});
afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe("worker · registrar os handlers sob tsx (#262)", () => {
  it("`ensureHandlersRegistered` carrega sem ERR_PACKAGE_PATH_NOT_EXPORTED", () => {
    const script = join(dir, "boot.ts");
    writeFileSync(
      script,
      [
        "(async () => {",
        "  const { ensureHandlersRegistered } = await import('@/lib/event-log/register-handlers');",
        "  ensureHandlersRegistered();",
        "  console.log('REGISTRADO');",
        "})();",
      ].join("\n"),
    );
    // `.mts` não: o worker real roda `.ts` em modo CJS, e é exatamente esse caminho que falhava.
    const r = spawnSync("pnpm", ["exec", "tsx", script], {
      cwd: raiz,
      encoding: "utf8",
      shell: process.platform === "win32",
      timeout: 120_000,
      env: {
        ...process.env,
        NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-de-teste",
        SUPABASE_SERVICE_ROLE_KEY: "service-de-teste",
      },
    });
    const saida = `${r.stdout}\n${r.stderr}`;
    expect(saida).not.toContain("ERR_PACKAGE_PATH_NOT_EXPORTED");
    expect(saida).toContain("REGISTRADO");
  }, 130_000);
});
