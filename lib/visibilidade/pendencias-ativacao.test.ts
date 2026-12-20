import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  ativacaoLiberada,
  pendenciasAbertas,
  PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO,
} from "./pendencias-ativacao";

describe("pendências que bloqueiam a ativação do acesso por unidade", () => {
  it("mantém a ativação bloqueada enquanto a conversa sem departamento atravessa unidades (D-4)", () => {
    expect(pendenciasAbertas()).toContain("conversa_sem_departamento");
    expect(pendenciasAbertas()).not.toContain("tabelas_filhas_de_contato");
    expect(ativacaoLiberada()).toBe(false);
  });

  it("lista vazia libera; lista com itens trava", () => {
    expect(ativacaoLiberada([])).toBe(true);
    expect(pendenciasAbertas([])).toEqual([]);
    const aberta = [{ id: "x", item: 1, descricao: "x" }];
    expect(ativacaoLiberada(aberta)).toBe(false);
    expect(pendenciasAbertas(aberta)).toEqual(["x"]);
  });

  it("ids únicos e cada item aponta um número do bloco de segurança do 04-tarefas.md", () => {
    const ids = PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    const doc = readFileSync("docs/specs/sdd/263-unidades-departamentos-funis/04-tarefas.md", "utf8");
    const bloco = doc.split("**De SEGURANÇA (visibilidade) — bloqueiam ligar:**")[1]?.split("**De ACABAMENTO")[0] ?? "";
    for (const p of PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO) {
      expect(bloco, `item ${p.item} (${p.id}) sumiu do documento`).toMatch(new RegExp(`^${p.item}\. `, "m"));
    }
  });
});
