import { describe, expect, it } from "vitest";

import type { SupabaseClient } from "@supabase/supabase-js";

import { validarPassagens } from "./handoff-regras";

const ORG = "org";
type Linha = Record<string, unknown>;
function banco(t: { funis: string[]; regras?: Linha[]; etapas?: Linha[] }) {
  return {
    from(tabela: string) {
      const q: Record<string, unknown> = {};
      let ids: string[] | null = null;
      q.select = () => q;
      q.eq = () => q;
      q.in = (_c: string, v: string[]) => ((ids = v), q);
      q.then = (ok: (v: unknown) => unknown) =>
        Promise.resolve({
          data:
            tabela === "crm_pipelines"
              ? t.funis.filter((f) => (ids ?? []).includes(f)).map((id) => ({ id }))
              : tabela === "crm_stages"
                ? (t.etapas ?? (ids ?? []).map((id) => ({ id, pipeline_id: id.replace(/^s-/, ""), is_won: false, is_lost: false, is_archived: false })))
                : (t.regras ?? []),
          error: null,
        }).then(ok);
      return q;
    },
  } as unknown as SupabaseClient;
}
const acao = (from: string, to: string) => ({ type: "handoff_to_pipeline", config: { source_pipeline_id: from, pipeline_id: to, stage_id: `s-${to}` } });

describe("validarPassagens", () => {
  it("regra sem passagem: nada a validar (e nenhuma consulta)", async () => {
    expect(await validarPassagens(banco({ funis: [] }), ORG, null, "lead.created", [{ type: "add_tag", config: {} }])).toBeNull();
  });

  it("gatilho que não é o ganho → 422 handoff_needs_won_trigger", async () => {
    expect(await validarPassagens(banco({ funis: ["A", "B"] }), ORG, null, "lead.created", [acao("A", "B")])).toMatchObject({ code: "handoff_needs_won_trigger" });
  });

  it("funil que quem configura não vê → 422 handoff_pipeline_out_of_scope, com os ids", async () => {
    expect(await validarPassagens(banco({ funis: ["A"] }), ORG, null, "lead.won", [acao("A", "B")])).toMatchObject({
      code: "handoff_pipeline_out_of_scope",
      details: { pipeline_ids: ["B"] },
    });
  });

  it("etapa de GANHO, de PERDA, arquivada ou de outro funil como destino → 422 handoff_stage_invalid", async () => {
    const aberta = { pipeline_id: "B", is_won: false, is_lost: false, is_archived: false };
    for (const etapa of [
      { ...aberta, id: "s-B", is_won: true },
      { ...aberta, id: "s-B", is_lost: true },
      { ...aberta, id: "s-B", is_archived: true },
      { ...aberta, id: "s-B", pipeline_id: "C" },
    ]) {
      expect(await validarPassagens(banco({ funis: ["A", "B"], etapas: [etapa] }), ORG, null, "lead.won", [acao("A", "B")])).toMatchObject({
        code: "handoff_stage_invalid",
        details: { stage_ids: ["s-B"] },
      });
    }
    expect(await validarPassagens(banco({ funis: ["A", "B"], etapas: [{ ...aberta, id: "s-B" }] }), ORG, null, "lead.won", [acao("A", "B")])).toBeNull();
  });

  it("cadeia A→B→C passa; voltar fecha ciclo → 422 handoff_cycle com o caminho (CA-9)", async () => {
    const regras = [{ id: "r1", actions: [acao("A", "B")] }];
    expect(await validarPassagens(banco({ funis: ["A", "B", "C"], regras }), ORG, null, "lead.won", [acao("B", "C")])).toBeNull();
    expect(await validarPassagens(banco({ funis: ["A", "B"], regras }), ORG, null, "lead.won", [acao("B", "A")])).toMatchObject({
      code: "handoff_cycle",
      details: { caminho: ["B", "A", "B"] },
    });
  });

  it("ao EDITAR, a própria regra não conta contra si mesma", async () => {
    const regras = [{ id: "r1", actions: [acao("A", "B")] }];
    expect(await validarPassagens(banco({ funis: ["A", "B"], regras }), ORG, "r1", "lead.won", [acao("A", "B")])).toBeNull();
  });

  it("duas ações da mesma regra que se fecham (A→B e B→A) também são ciclo", async () => {
    expect(await validarPassagens(banco({ funis: ["A", "B"] }), ORG, null, "lead.won", [acao("A", "B"), acao("B", "A")])).toMatchObject({ code: "handoff_cycle" });
  });
});
