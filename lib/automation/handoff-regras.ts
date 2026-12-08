/**
 * Validação, ao SALVAR uma regra, das ações `handoff_to_pipeline` (spec 263, PR7 / D10, Q-10, RNF-1):
 *  1. o gatilho tem de ser "negócio ganho" (outro gatilho faria a passagem disparar sem ganho);
 *  2. quem configura precisa VER os dois funis (sessão do usuário, sob a RLS: com o acesso por unidade ligado, um gerente de
 *     uma unidade não liga o funil dela ao de outra);
 *  3. a etapa de destino existe NO funil de destino e é uma etapa aberta (nem ganho, nem perda, nem arquivada): o card novo
 *     nasce para ser trabalhado, e a regra que aponta para uma etapa de fechamento falharia em toda execução;
 *  4. a regra não pode fechar ciclo com as demais da organização.
 * Devolve o erro pronto para a resposta, ou `null` se está tudo certo. Não escreve nada.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { arestasDasAcoes, cicloQueAArestaFecha } from "./handoff-ciclo";

export interface ErroDePassagem {
  code: "handoff_needs_won_trigger" | "handoff_pipeline_out_of_scope" | "handoff_stage_invalid" | "handoff_cycle";
  message: string;
  status: 422;
  details?: Record<string, unknown>;
}

export async function validarPassagens(
  supabase: SupabaseClient,
  organizationId: string,
  regraId: string | null,
  triggerEvent: string,
  acoes: ReadonlyArray<{ type: string; config?: unknown }>,
): Promise<ErroDePassagem | null> {
  const novas = arestasDasAcoes(regraId, acoes);
  if (novas.length === 0) return null;

  if (triggerEvent !== "lead.won") {
    return { code: "handoff_needs_won_trigger", status: 422, message: "A passagem entre funis só funciona no gatilho «Quando um negócio for ganho»." };
  }

  const funis = [...new Set(novas.flatMap((a) => [a.from, a.to]))];
  const { data: visiveis, error } = await supabase.from("crm_pipelines").select("id").eq("organization_id", organizationId).in("id", funis);
  if (error) throw new Error(error.message);
  const ok = new Set(((visiveis ?? []) as Array<{ id: string }>).map((f) => f.id));
  const fora = funis.filter((f) => !ok.has(f));
  if (fora.length > 0) {
    return { code: "handoff_pipeline_out_of_scope", status: 422, message: "Você não tem acesso a um dos funis escolhidos.", details: { pipeline_ids: fora } };
  }

  const destinos = acoes
    .filter((a) => a.type === "handoff_to_pipeline")
    .map((a) => a.config as { pipeline_id?: unknown; stage_id?: unknown })
    .filter((c) => typeof c.pipeline_id === "string" && typeof c.stage_id === "string")
    .map((c) => ({ pipeline: c.pipeline_id as string, stage: c.stage_id as string }));
  if (destinos.length > 0) {
    const { data: etapas, error: eEtapas } = await supabase
      .from("crm_stages")
      .select("id, pipeline_id, is_won, is_lost, is_archived")
      .eq("organization_id", organizationId)
      .in("id", [...new Set(destinos.map((d) => d.stage))]);
    if (eEtapas) throw new Error(eEtapas.message);
    const porId = new Map(
      ((etapas ?? []) as Array<{ id: string; pipeline_id: string; is_won: boolean; is_lost: boolean; is_archived: boolean }>).map((e) => [e.id, e]),
    );
    const ruins = destinos.filter((d) => {
      const e = porId.get(d.stage);
      return !e || e.pipeline_id !== d.pipeline || e.is_won || e.is_lost || e.is_archived;
    });
    if (ruins.length > 0) {
      return {
        code: "handoff_stage_invalid",
        status: 422,
        message: "Escolha uma etapa aberta do funil de destino: etapa de ganho, de perda ou arquivada não recebe um card novo.",
        details: { stage_ids: ruins.map((d) => d.stage) },
      };
    }
  }

  const { data: regras, error: eRegras } = await supabase.from("automation_rules").select("id, actions").eq("organization_id", organizationId);
  if (eRegras) throw new Error(eRegras.message);
  const existentes = ((regras ?? []) as Array<{ id: string; actions: unknown }>)
    .filter((r) => r.id !== regraId)
    .flatMap((r) => arestasDasAcoes(r.id, Array.isArray(r.actions) ? (r.actions as Array<{ type: string; config?: unknown }>) : []));
  // As arestas da própria regra entram umas contra as outras (duas ações A→B e B→A na mesma regra também fecham ciclo).
  const acumuladas = [...existentes];
  for (const nova of novas) {
    const caminho = cicloQueAArestaFecha(acumuladas, nova);
    if (caminho) {
      return { code: "handoff_cycle", status: 422, message: "Esta passagem fecha um ciclo entre funis: o negócio voltaria a um funil por onde já passou.", details: { caminho } };
    }
    acumuladas.push(nova);
  }
  return null;
}
