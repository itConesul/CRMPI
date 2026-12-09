/**
 * Ação `handoff_to_pipeline` (spec 263, PR7): só no gatilho `lead.won`, só para o card ganho no funil de origem declarado, e
 * tudo o mais é do banco (`fn_handoff_lead`, provada em `tests/invariants/passagem-entre-funis.test.ts`).
 */
import { describe, expect, it, vi } from "vitest";

import { getAction } from "@/lib/automation/actions";
import "@/lib/automation/actions/handoff-to-pipeline";
import type { ActionCtx } from "@/lib/automation/types";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "aaaaaaaa-0000-4000-8000-000000000002";
const E = "aaaaaaaa-0000-4000-8000-000000000003";
const U = "aaaaaaaa-0000-4000-8000-000000000004";

function ctx(over: { evento?: string; lead?: unknown; rpc?: ReturnType<typeof vi.fn> } = {}) {
  const rpc = over.rpc ?? vi.fn(async () => ({ data: { target_lead_id: "novo", created: true }, error: null }));
  const c = {
    admin: { rpc },
    organizationId: "org",
    ruleId: "regra",
    ruleName: "R",
    requestId: "rule:regra",
    event: { event_type: over.evento ?? "lead.won" },
    context: { lead: over.lead === undefined ? { id: "lead-1", pipeline_id: A } : over.lead },
  } as unknown as ActionCtx;
  return { c, rpc };
}
const acao = () => getAction("handoff_to_pipeline")!;
const cfg = (extra: Record<string, unknown> = {}) => ({ source_pipeline_id: A, pipeline_id: B, stage_id: E, owner: "none", ...extra });

describe("handoff_to_pipeline", () => {
  it("está registrada no motor", () => expect(acao()).toBeDefined());

  it("chama fn_handoff_lead com a organização, a regra, o card e o destino", async () => {
    const { c, rpc } = ctx();
    const r = await acao().execute(c, cfg());
    expect(r).toMatchObject({ status: "success", detail: { target_lead_id: "novo", created: true } });
    expect(rpc).toHaveBeenCalledWith("fn_handoff_lead", { p_org: "org", p_rule: "regra", p_source: "lead-1", p_pipeline: B, p_stage: E, p_owner_mode: "none", p_owner: null });
  });

  it("dono: 'same' e 'fixed' viajam; 'fixed' sem pessoa falha antes de tocar o banco", async () => {
    const same = ctx();
    await acao().execute(same.c, cfg({ owner: "same" }));
    expect(same.rpc.mock.calls[0]![1]).toMatchObject({ p_owner_mode: "same", p_owner: null });
    const fixo = ctx();
    await acao().execute(fixo.c, cfg({ owner: "fixed", owner_user_id: U }));
    expect(fixo.rpc.mock.calls[0]![1]).toMatchObject({ p_owner_mode: "fixed", p_owner: U });
    const sem = ctx();
    expect(await acao().execute(sem.c, cfg({ owner: "fixed" }))).toMatchObject({ status: "failed", error: "missing_config" });
    expect(sem.rpc).not.toHaveBeenCalled();
  });

  it("só no ganho: outro evento, card de outro funil ou evento sem card são PULADOS e nada vai ao banco", async () => {
    for (const [evento, lead, motivo] of [
      ["lead.lost", undefined, "not_a_won_event"],
      ["lead.won", { id: "l", pipeline_id: B }, "other_pipeline"],
      ["lead.won", null, "no_lead"],
    ] as const) {
      const { c, rpc } = ctx({ evento, lead });
      expect(await acao().execute(c, cfg())).toMatchObject({ status: "skipped", detail: { reason: motivo } });
      expect(rpc).not.toHaveBeenCalled();
    }
  });

  it("configuração incompleta falha sem tocar o banco", async () => {
    const { c, rpc } = ctx();
    expect(await acao().execute(c, { pipeline_id: B })).toMatchObject({ status: "failed", error: "missing_config" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("erro do banco vira o MOTIVO no registro da regra (cadeia cortada, destino inválido, dono inválido)", async () => {
    for (const motivo of ["handoff_chain_too_long", "handoff_target_invalid", "handoff_owner_invalid"]) {
      const { c } = ctx({ rpc: vi.fn(async () => ({ data: null, error: { message: `${motivo}` } })) });
      expect(await acao().execute(c, cfg())).toEqual({ type: "handoff_to_pipeline", status: "failed", error: motivo });
    }
  });
});
