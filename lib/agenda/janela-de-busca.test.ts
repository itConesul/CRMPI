/**
 * #173, item 3 — o painel pede a janela que o TIPO de agendamento abre.
 *
 * Pedia sempre 30 dias, e o padrão de um tipo (`booking_window_days`) é 60: a
 * tela mostrava metade do que a IA e a API ofereciam.
 */
import { describe, expect, it } from "vitest";

import { janelaDeBuscaDoPainel, MAXIMO_DE_DIAS } from "@/lib/agenda/janela-de-busca";

const AGORA = new Date("2027-01-31T21:00:00.000Z");

const diasPedidos = (janelaDias: number) => {
  const { de, ate } = janelaDeBuscaDoPainel(AGORA, janelaDias);
  expect(de).toBe(AGORA.toISOString());
  return (new Date(ate).getTime() - new Date(de).getTime()) / 86_400_000;
};

describe("janelaDeBuscaDoPainel", () => {
  it.each([1, 7, 30, 45, 60, 62])("tipo com janela de %i dia(s) pede a janela inteira", (dias) => {
    expect(diasPedidos(dias)).toBe(dias);
  });

  it.each([63, 90, 365])("janela de %i dias para no teto que a rota aceita", (dias) => {
    expect(diasPedidos(dias)).toBe(MAXIMO_DE_DIAS);
  });
});
