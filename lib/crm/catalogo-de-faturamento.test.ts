import { describe, expect, it } from "vitest";

import { defeitosDoCatalogo, type CatalogoDeFaturamento } from "./catalogo-de-faturamento";

const emp = (id: string, servicos: string[]) => ({
  id,
  nome: `Empresa ${id}`,
  formas: ["PIX"],
  servicos: servicos.map((s) => ({ id: s, nome: `Serviço ${s}` })),
});

describe("defeitosDoCatalogo (CA-14: id único em todo o catálogo)", () => {
  it("catálogo sem repetição não tem defeito", () => {
    const c: CatalogoDeFaturamento = { empresas: [emp("a", ["s1", "s2"]), emp("b", ["s3"])] };
    expect(defeitosDoCatalogo(c)).toEqual([]);
  });

  it("catálogo vazio, e empresa sem serviço, não são defeito (o diálogo avisa, não bloqueia)", () => {
    expect(defeitosDoCatalogo({ empresas: [] })).toEqual([]);
    expect(defeitosDoCatalogo({ empresas: [emp("a", [])] })).toEqual([]);
  });

  it("dois serviços de mesmo id na MESMA empresa", () => {
    const c = { empresas: [emp("a", ["s1", "s1"])] };
    expect(defeitosDoCatalogo(c)).toEqual([{ codigo: "servico_id_repetido", id: "s1" }]);
  });

  it("dois serviços de mesmo id em empresas DIFERENTES (global, não por empresa)", () => {
    const c = { empresas: [emp("a", ["s1"]), emp("b", ["s1"])] };
    expect(defeitosDoCatalogo(c)).toEqual([{ codigo: "servico_id_repetido", id: "s1" }]);
  });

  it("duas empresas de mesmo id", () => {
    const c = { empresas: [emp("a", ["s1"]), emp("a", ["s2"])] };
    expect(defeitosDoCatalogo(c)).toEqual([{ codigo: "empresa_id_repetido", id: "a" }]);
  });

  it("um id repetido três vezes é um defeito só, e o de empresa não se confunde com o de serviço", () => {
    const c = { empresas: [emp("x", ["x", "x", "x"])] };
    expect(defeitosDoCatalogo(c)).toEqual([{ codigo: "servico_id_repetido", id: "x" }]);
  });

  it("é puro: não muda o catálogo", () => {
    const c = { empresas: [emp("a", ["s1", "s1"])] };
    const copia = JSON.parse(JSON.stringify(c));
    defeitosDoCatalogo(c);
    expect(c).toEqual(copia);
  });
});
