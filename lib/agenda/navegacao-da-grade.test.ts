/**
 * #173, item 1 — "Período anterior" e "Próximo período" no Mês andam UM MÊS.
 *
 * Andavam 30 dias: no dia 1 de um mês de 31 o "próximo" não saía do mês, em
 * 30 e 31/01 ele pulava fevereiro, e o "anterior" tinha os erros espelhados.
 *
 * E o dia não se perde no caminho: a posição guarda a data de PARTIDA e quantos
 * meses se andou. Somando mês sobre o resultado anterior, 31/01 virava 28/02 e
 * ficava no dia 28 para sempre.
 *
 * Datas FIXAS: nada aqui lê o relógio. Em vez de escolher as datas ruins à mão,
 * o teste passa por todos os dias de dois anos (2027 e o bissexto 2028).
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  addDays,
  differenceInCalendarDays,
  differenceInCalendarMonths,
  getDate,
  getDaysInMonth,
} from "date-fns";
import { describe, expect, it } from "vitest";

import { ancoraEm, andarNaGrade, dataDaAncora, type AncoraDaGrade } from "@/lib/agenda/janela-da-grade";

/** Meio-dia local: longe de qualquer borda de fuso. */
const dia = (a: number, m: number, d: number) => new Date(a, m - 1, d, 12);

const TODOS_OS_DIAS = Array.from({ length: 365 + 366 }, (_, i) => addDays(dia(2027, 1, 1), i));

/** As datas por onde a tela passa clicando `cliques` vezes no mesmo sentido. */
function percorrer(partida: Date, sentido: 1 | -1, cliques: number): Date[] {
  let posicao = ancoraEm(partida);
  return Array.from({ length: cliques }, () => {
    posicao = andarNaGrade("mes", posicao, sentido);
    return dataDaAncora(posicao);
  });
}

function voltar(posicao: AncoraDaGrade, sentido: 1 | -1, cliques: number): AncoraDaGrade {
  for (let i = 0; i < cliques; i++) posicao = andarNaGrade("mes", posicao, sentido);
  return posicao;
}

describe("andarNaGrade — Mês", () => {
  it.each([
    ["próximo", 1],
    ["anterior", -1],
  ] as const)("«%s»: cada clique muda um mês e mantém o dia de partida", (_nome, sentido) => {
    const errados: string[] = [];
    for (const partida of TODOS_OS_DIAS) {
      let antes = partida;
      for (const atual of percorrer(partida, sentido, 14)) {
        const diaEsperado = Math.min(getDate(partida), getDaysInMonth(atual));
        if (differenceInCalendarMonths(atual, antes) !== sentido || getDate(atual) !== diaEsperado) {
          errados.push(`${partida.toDateString()}: ${antes.toDateString()} -> ${atual.toDateString()}`);
        }
        antes = atual;
      }
    }

    expect(errados).toEqual([]);
  });

  it("ir e voltar o mesmo número de cliques devolve a data de partida", () => {
    for (const partida of TODOS_OS_DIAS) {
      const ida = voltar(ancoraEm(partida), 1, 13);
      expect(dataDaAncora(voltar(ida, -1, 13))).toEqual(partida);
    }
  });

  it.each([
    ["31/01/2027", dia(2027, 1, 31), [dia(2027, 2, 28), dia(2027, 3, 31), dia(2027, 4, 30)]],
    ["31/01/2028 (bissexto)", dia(2028, 1, 31), [dia(2028, 2, 29), dia(2028, 3, 31), dia(2028, 4, 30)]],
    ["31/12/2027 (virada de ano)", dia(2027, 12, 31), [dia(2028, 1, 31), dia(2028, 2, 29), dia(2028, 3, 31)]],
  ])("a partir de %s o dia não encosta em fevereiro", (_nome, partida, esperado) => {
    expect(percorrer(partida, 1, 3)).toEqual(esperado);
  });

  it("29/02 só encurta no ano que não tem o dia, e volta no próximo bissexto", () => {
    const datas = percorrer(dia(2028, 2, 29), 1, 48);
    expect(datas[11]).toEqual(dia(2029, 2, 28));
    expect(datas[47]).toEqual(dia(2032, 2, 29));
  });
});

describe("andarNaGrade — Semana e Dia", () => {
  it.each([
    ["semana", 7],
    ["dia", 1],
  ] as const)("%s anda %i dia(s) de calendário nos dois sentidos", (visao, dias) => {
    for (const d of TODOS_OS_DIAS) {
      const de = ancoraEm(d);
      expect(differenceInCalendarDays(dataDaAncora(andarNaGrade(visao, de, 1)), d)).toBe(dias);
      expect(differenceInCalendarDays(dataDaAncora(andarNaGrade(visao, de, -1)), d)).toBe(-dias);
    }
  });

  it("parte do que está na tela, e passa a ser a partida nova do Mês", () => {
    // 31/01 → Mês próximo mostra 28/02 → Semana próxima vai a 07/03.
    const emFevereiro = andarNaGrade("mes", ancoraEm(dia(2027, 1, 31)), 1);
    const naSemana = andarNaGrade("semana", emFevereiro, 1);
    expect(dataDaAncora(naSemana)).toEqual(dia(2027, 3, 7));
    expect(dataDaAncora(andarNaGrade("mes", naSemana, 1))).toEqual(dia(2027, 4, 7));
  });
});

describe("a tela usa a mesma regra", () => {
  const tela = readFileSync(
    path.resolve(__dirname, "..", "..", "app/app/agenda/_client.tsx"),
    "utf8",
  );

  it.each([
    ["periodo-anterior", "-1"],
    ["periodo-seguinte", "1"],
  ])("o botão %s chama andarNaGrade com sentido %s", (testid, sentido) => {
    const depois = tela.slice(tela.indexOf(`data-testid="${testid}"`));
    expect(depois.slice(0, depois.indexOf("</Button>"))).toContain(
      `setPosicao((p) => andarNaGrade(visao, p, ${sentido}))`,
    );
  });
});
