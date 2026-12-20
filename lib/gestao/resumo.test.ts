import { describe, expect, it } from "vitest";

import { agregarNegocios, taxaDeGanho, variacao } from "./resumo";

const de = new Date("2026-12-01T00:00:00Z");
const ate = new Date("2026-12-31T00:00:00Z");

describe("agregarNegocios", () => {
  it("conta novo, ganho (com valor) e perdido na janela, por funil", () => {
    const r = agregarNegocios(
      [
        { pipeline_id: "p1", status: "open", value_cents: 100, created_at: "2026-12-05T00:00:00Z", closed_at: null },
        { pipeline_id: "p1", status: "won", value_cents: 500, created_at: "2026-11-01T00:00:00Z", closed_at: "2026-12-10T00:00:00Z" },
        { pipeline_id: "p2", status: "lost", value_cents: 900, created_at: "2026-12-02T00:00:00Z", closed_at: "2026-12-03T00:00:00Z" },
      ],
      de,
      ate,
    );
    expect(r.total).toEqual({ negocios_novos: 2, ganhos: 1, perdidos: 1, valor_ganho_cents: 500 });
    expect(r.porFunil.find((l) => l.pipeline_id === "p1")).toMatchObject({ negocios_novos: 1, ganhos: 1, valor_ganho_cents: 500 });
    expect(r.porFunil.find((l) => l.pipeline_id === "p2")).toMatchObject({ negocios_novos: 1, perdidos: 1, valor_ganho_cents: 0 });
  });

  it("fechado FORA da janela não conta como ganho; o fim da janela é aberto", () => {
    const r = agregarNegocios(
      [{ pipeline_id: "p1", status: "won", value_cents: 1, created_at: "2026-10-01T00:00:00Z", closed_at: "2026-12-31T00:00:00Z" }],
      de,
      ate,
    );
    expect(r.total.ganhos).toBe(0);
    expect(r.porFunil).toEqual([]);
  });
});

describe("variacao e taxaDeGanho", () => {
  it("variação com base e sem base", () => {
    expect(variacao(15, 10)).toBe(50);
    expect(variacao(5, 10)).toBe(-50);
    expect(variacao(3, 0)).toBeNull();
  });
  it("taxa de ganho entre fechados", () => {
    expect(taxaDeGanho({ ganhos: 3, perdidos: 1 })).toBe(75);
    expect(taxaDeGanho({ ganhos: 0, perdidos: 0 })).toBeNull();
  });
});
