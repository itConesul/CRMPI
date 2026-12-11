import { describe, expect, it } from "vitest";

import { arestasDasAcoes, cicloQueAArestaFecha } from "./handoff-ciclo";

const e = (from: string, to: string, ruleId: string | null = null) => ({ ruleId, from, to });

describe("cicloQueAArestaFecha (CA-9)", () => {
  it("A→B isolada não é ciclo", () => expect(cicloQueAArestaFecha([], e("A", "B"))).toBeNull());

  it("funil para ele mesmo é ciclo", () => expect(cicloQueAArestaFecha([], e("A", "A"))).toEqual(["A", "A"]));

  it("cadeia A→B→C é permitida: cada salto uma regra própria", () => {
    expect(cicloQueAArestaFecha([e("A", "B")], e("B", "C"))).toBeNull();
    expect(cicloQueAArestaFecha([e("A", "B"), e("B", "C")], e("A", "C"))).toBeNull(); // atalho não fecha ciclo
  });

  it("voltar a um funil já presente na cadeia fecha ciclo, e o caminho é devolvido", () => {
    expect(cicloQueAArestaFecha([e("A", "B")], e("B", "A"))).toEqual(["B", "A", "B"]);
    expect(cicloQueAArestaFecha([e("A", "B"), e("B", "C")], e("C", "A"))).toEqual(["C", "A", "B", "C"]);
  });

  it("não se perde em grafo com ramos e com laço que não passa pela aresta nova", () => {
    const grafo = [e("A", "B"), e("A", "C"), e("C", "D"), e("D", "C")];
    expect(cicloQueAArestaFecha(grafo, e("B", "E"))).toBeNull();
    expect(cicloQueAArestaFecha(grafo, e("D", "A"))).toEqual(["D", "A", "C", "D"]);
  });
});

describe("arestasDasAcoes", () => {
  it("lê origem e destino só de ação handoff_to_pipeline", () => {
    expect(
      arestasDasAcoes("r1", [
        { type: "add_tag", config: { tags: ["x"] } },
        { type: "handoff_to_pipeline", config: { source_pipeline_id: "A", pipeline_id: "B", stage_id: "s" } },
        { type: "handoff_to_pipeline", config: { pipeline_id: "B" } },
      ]),
    ).toEqual([{ ruleId: "r1", from: "A", to: "B" }]);
  });
});
