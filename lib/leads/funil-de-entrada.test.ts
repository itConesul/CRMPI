/**
 * `funilDeEntrada` com a entrada do NÚMERO (spec 263, PR6 / D9): número → padrão da organização → erro. Entrada inválida
 * (funil arquivado, etapa fechada) NÃO derruba o lead: cai no padrão e devolve o aviso `entry_funnel_invalid`.
 */
import { describe, expect, it } from "vitest";

import type { SupabaseClient } from "@supabase/supabase-js";

import { funilDeEntrada } from "./nascimento-do-lead";

const ORG = "org";
const CONVERSA = "conversa-1";
type Linha = Record<string, unknown>;

function banco(t: Record<string, Linha[]>) {
  const consultadas: string[] = [];
  const db = {
    from(tabela: string) {
      consultadas.push(tabela);
      const filtros: Array<[string, unknown]> = [];
      let ordem = false;
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (c: string, v: unknown) => (filtros.push([c, v]), q),
        order: () => ((ordem = true), q),
        limit: () => q,
        maybeSingle: async () => {
          const achadas = (t[tabela] ?? []).filter((l) => filtros.every(([c, v]) => l[c] === v));
          if (ordem) achadas.sort((a, b) => Number(a.position) - Number(b.position));
          return { data: achadas[0] ?? null, error: null };
        },
      };
      return q;
    },
  } as unknown as SupabaseClient;
  return { db, consultadas };
}

const base = (): Record<string, Linha[]> => ({
  conversations: [{ organization_id: ORG, id: CONVERSA, channel_session_id: "canal" }],
  channel_sessions: [{ organization_id: ORG, id: "canal", entry_pipeline_id: null, entry_stage_id: null }],
  crm_pipelines: [
    { organization_id: ORG, id: "p-padrao", is_default: true, is_archived: false },
    { organization_id: ORG, id: "p-entrada", is_default: false, is_archived: false },
  ],
  crm_stages: [
    { organization_id: ORG, id: "e-padrao", pipeline_id: "p-padrao", position: 1, is_archived: false, is_won: false, is_lost: false },
    { organization_id: ORG, id: "e-entrada-2", pipeline_id: "p-entrada", position: 2, is_archived: false, is_won: false, is_lost: false },
    { organization_id: ORG, id: "e-entrada-1", pipeline_id: "p-entrada", position: 1, is_archived: false, is_won: false, is_lost: false },
  ],
});

describe("funilDeEntrada", () => {
  it("sem conversa ou número sem entrada: o padrão da organização, como sempre (e nenhuma consulta ao número sem conversa)", async () => {
    const { db, consultadas } = banco(base());
    expect(await funilDeEntrada(db, ORG)).toMatchObject({ pipelineId: "p-padrao", stageId: "e-padrao", origem: "padrao" });
    expect(consultadas).not.toContain("conversations");
    expect(await funilDeEntrada(db, ORG, CONVERSA)).toMatchObject({ pipelineId: "p-padrao", origem: "padrao" });
  });

  it("número com entrada: o funil dele e a PRIMEIRA etapa aberta", async () => {
    const t = base();
    t.channel_sessions![0]!.entry_pipeline_id = "p-entrada";
    expect(await funilDeEntrada(banco(t).db, ORG, CONVERSA)).toMatchObject({ pipelineId: "p-entrada", stageId: "e-entrada-1", origem: "numero" });
  });

  it("número com etapa de entrada escolhida: a etapa escolhida", async () => {
    const t = base();
    Object.assign(t.channel_sessions![0]!, { entry_pipeline_id: "p-entrada", entry_stage_id: "e-entrada-2" });
    expect(await funilDeEntrada(banco(t).db, ORG, CONVERSA)).toMatchObject({ pipelineId: "p-entrada", stageId: "e-entrada-2" });
  });

  it("funil de entrada arquivado: cai no padrão e AVISA (o lead não deixa de nascer)", async () => {
    const t = base();
    t.channel_sessions![0]!.entry_pipeline_id = "p-entrada";
    t.crm_pipelines![1]!.is_archived = true;
    expect(await funilDeEntrada(banco(t).db, ORG, CONVERSA)).toMatchObject({ pipelineId: "p-padrao", origem: "padrao", avisoDoNumero: "entry_funnel_invalid" });
  });

  it("etapa de entrada fechada: cai no padrão e AVISA", async () => {
    const t = base();
    Object.assign(t.channel_sessions![0]!, { entry_pipeline_id: "p-entrada", entry_stage_id: "e-entrada-2" });
    t.crm_stages![1]!.is_won = true;
    expect(await funilDeEntrada(banco(t).db, ORG, CONVERSA)).toMatchObject({ pipelineId: "p-padrao", avisoDoNumero: "entry_funnel_invalid" });
  });

  it("sem padrão e sem entrada: o erro de sempre", async () => {
    const t = base();
    t.crm_pipelines![0]!.is_default = false;
    expect(await funilDeEntrada(banco(t).db, ORG, CONVERSA)).toEqual({ erro: "sem_funil_de_entrada" });
  });
});
