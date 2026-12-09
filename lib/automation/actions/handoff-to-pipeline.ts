/**
 * Ação `handoff_to_pipeline` — a passagem do negócio GANHO de um funil para outro (spec 263, PR7 / D10).
 *
 * Roda só no gatilho `lead.won` e só para o card ganho no funil de ORIGEM declarado na ação (outro funil: `skipped`). Tudo
 * acontece em `fn_handoff_lead` (uma transação): idempotente por (regra, card de origem), cria o card de destino mesmo se o
 * contato já tem card aberto lá, dono configurável, uma atividade em cada card, cadeia cortada em 5 saltos.
 * Não reusa `create_or_move_lead`: aquela recusa funil diferente do atual (`cross_pipeline_move_not_allowed`) por desenho.
 */
import { registerAction } from "@/lib/automation/actions";
import type { ActionCtx, ActionResultDetail } from "@/lib/automation/types";

const TIPO = "handoff_to_pipeline";

async function execute(ctx: ActionCtx, config: Record<string, unknown>): Promise<ActionResultDetail> {
  const origem = typeof config.source_pipeline_id === "string" ? config.source_pipeline_id : null;
  const pipelineId = typeof config.pipeline_id === "string" ? config.pipeline_id : null;
  const stageId = typeof config.stage_id === "string" ? config.stage_id : null;
  if (!origem || !pipelineId || !stageId) return { type: TIPO, status: "failed", error: "missing_config" };

  if (ctx.event.event_type !== "lead.won") return { type: TIPO, status: "skipped", detail: { reason: "not_a_won_event" } };
  const lead = ctx.context.lead as { id?: string; pipeline_id?: string } | undefined;
  if (!lead?.id) return { type: TIPO, status: "skipped", detail: { reason: "no_lead" } };
  if (lead.pipeline_id !== origem) return { type: TIPO, status: "skipped", detail: { reason: "other_pipeline" } };

  const modo = config.owner === "same" || config.owner === "fixed" ? config.owner : "none";
  const dono = modo === "fixed" && typeof config.owner_user_id === "string" ? config.owner_user_id : null;
  if (modo === "fixed" && !dono) return { type: TIPO, status: "failed", error: "missing_config" };

  const { data, error } = await ctx.admin.rpc("fn_handoff_lead", {
    p_org: ctx.organizationId,
    p_rule: ctx.ruleId,
    p_source: lead.id,
    p_pipeline: pipelineId,
    p_stage: stageId,
    p_owner_mode: modo,
    p_owner: dono,
  });
  if (error) {
    // `handoff_chain_too_long`, `handoff_target_invalid`, `handoff_owner_invalid`: o motivo vai ao registro da regra.
    const motivo = /handoff_[a-z_]+/.exec(error.message)?.[0] ?? "handoff_failed";
    return { type: TIPO, status: "failed", error: motivo };
  }
  const r = data as { target_lead_id?: string; created?: boolean } | null;
  return { type: TIPO, status: "success", detail: { target_lead_id: r?.target_lead_id ?? null, created: r?.created ?? false } };
}

registerAction({ type: TIPO, execute });
