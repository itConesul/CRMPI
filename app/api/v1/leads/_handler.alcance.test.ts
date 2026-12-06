/**
 * O que `moveLeadHandler` lê de `crm_lead_activities` não é conversa e não sai na resposta (#67, T3.6, T6).
 *
 * O MCP chama este handler com o client de serviço, e um token sem `actor:ai_agent` entra como ator `user`, que é o ramo
 * que lê o histórico (o laço de correção da IA). A varredura de visibilidade classifica essa leitura como dispensada
 * porque ela (1) só pede `type = 'stage_changed'`, que não é atividade conversacional, e (2) não devolve o que leu.
 * Este teste fixa as duas condições.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/atendimento/origem", () => ({ observeServiceOrigin: async () => null }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: async () => ({ error: null }) }) }));
vi.mock("@/lib/leads/activity-emitter", () => ({
  emitLeadActivity: async () => ({ ok: true }),
  stageChangeReason: () => "movido",
}));

import { moveLeadHandler } from "./_handler";

const ORG = "22222222-2222-4222-8222-222222222222";
const SEGREDO = "etapa-que-so-esta-no-historico";
const LEAD = { id: "l1", organization_id: ORG, pipeline_id: "p1", stage_id: "s1", contact_id: "c1", updated_at: "t0", status: "open" };

const filtrosDoHistorico: Array<[string, unknown]> = [];

function supabaseFalso() {
  return {
    from(tabela: string) {
      let atualizando = false;
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit"]) q[m] = () => q;
      q.update = () => ((atualizando = true), q);
      q.eq = (coluna: string, valor: unknown) => {
        if (tabela === "crm_lead_activities") filtrosDoHistorico.push([coluna, valor]);
        return q;
      };
      q.maybeSingle = async () => {
        if (tabela === "crm_stages") return { data: { id: "s2", pipeline_id: "p1", organization_id: ORG, name: "Nova" }, error: null };
        return { data: atualizando ? { ...LEAD, stage_id: "s2" } : LEAD, error: null };
      };
      q.then = (ok: (v: unknown) => unknown) =>
        ok({
          data: [{ actor_kind: "ai_agent", actor_agent_id: "a1", payload: { from_stage_id: SEGREDO }, performed_at: "2026-01-01T00:00:00Z" }],
          error: null,
        });
      return q;
    },
  };
}

describe("moveLeadHandler e o alcance do token", () => {
  it("lê só atividade `stage_changed` e não devolve o histórico", async () => {
    const r = await moveLeadHandler(
      supabaseFalso() as never,
      { organization_id: ORG, actor: { type: "user", id: "t1" }, requestId: "r" } as never,
      "l1",
      { to_stage_id: "s2", position_in_stage: 1 } as never,
    );
    expect(filtrosDoHistorico).toContainEqual(["type", "stage_changed"]);
    expect(JSON.stringify(r)).not.toContain(SEGREDO);
  });
});
