/**
 * Toda chamada de `carregarAtor`/`carregarAtores` passa o CONTEXTO da organização (spec 263, PR4a).
 *
 * Sem ele, o carregamento supõe "acesso por unidade desligado" e não lê o alcance: o gerente de uma organização que ligou o
 * interruptor veria todas as unidades por esse chamador, e a falha é silenciosa. É o mesmo defeito que a varredura de
 * visibilidade existe para pegar, só que no carregamento. Esta varredura é o que fecha o chamador esquecido.
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { describe, expect, it } from "vitest";

const RAIZ = process.cwd();
const PASTAS = ["app", "lib", "workers"];

function arquivos(dir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === ".next") continue;
      arquivos(p, acc);
    } else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name)) acc.push(p);
  }
  return acc;
}

/** Devolve o texto da lista de argumentos da chamada que começa em `inicio` (parêntese de abertura). */
function argumentos(src: string, inicio: number): string {
  let prof = 0;
  for (let i = inicio; i < src.length; i++) {
    if (src[i] === "(") prof++;
    else if (src[i] === ")" && --prof === 0) return src.slice(inicio + 1, i);
  }
  return src.slice(inicio);
}

describe("carregarAtor / carregarAtores sempre recebem o contexto", () => {
  const achados: Array<{ arquivo: string; chamada: string; ok: boolean }> = [];
  for (const pasta of PASTAS) {
    for (const f of arquivos(path.join(RAIZ, pasta))) {
      const rel = path.relative(RAIZ, f).replaceAll("\\", "/");
      if (rel === "lib/visibilidade/carregar.ts") continue;
      const src = fs.readFileSync(f, "utf8");
      for (const m of src.matchAll(/\bcarregarAtor(es)?\s*\(/g)) {
        const args = argumentos(src, m.index! + m[0].length - 1);
        const ok = m[1] ? /,\s*[^,]+,\s*[^,]+,\s*\w[\w.]*\s*$/s.test(args) || /contexto/.test(args) : /contexto/.test(args);
        achados.push({ arquivo: rel, chamada: m[0], ok });
      }
    }
  }

  it("controle positivo: a varredura enxerga os chamadores conhecidos", () => {
    expect(achados.length).toBeGreaterThanOrEqual(5);
  });

  it("nenhuma chamada deixa o contexto de fora", () => {
    expect(achados.filter((a) => !a.ok).map((a) => `${a.arquivo} ${a.chamada}`)).toEqual([]);
  });
});
