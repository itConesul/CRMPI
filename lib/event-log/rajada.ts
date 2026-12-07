import type { SupabaseClient } from "@supabase/supabase-js";

import { RAJADA_JANELA_MS, RAJADA_LIMITE } from "@/lib/automation/gatilhos-de-desfecho";
import type { EventRow } from "@/lib/event-log/dispatcher";

/**
 * Disjuntor de rajada do motor de automação (ver `lib/automation/gatilhos-de-desfecho.ts`). Verdadeiro quando o MESMO
 * negócio já acumulou mais que `RAJADA_LIMITE` eventos deste tipo na janela.
 *
 * Mora aqui, e não em `lib/automation/engine.ts`, porque lê a fila (`event_log`) como processo de sistema: o prefixo
 * `lib/event-log/` é a categoria `sistema` da varredura de visibilidade, e a lista de dívida dela só diminui.
 *
 * Falha de leitura NÃO bloqueia: o disjuntor é uma defesa a mais, e parar toda automação por um erro de consulta
 * seria pior que o laço que ele existe para evitar.
 */
export async function rajadaDeEventos(admin: SupabaseClient, row: EventRow): Promise<boolean> {
  if (!row.entity_id) return false;
  const desde = new Date(Date.now() - RAJADA_JANELA_MS).toISOString();
  const { data, error } = await admin
    .from("event_log")
    .select("id")
    .eq("organization_id", row.organization_id)
    .eq("event_type", row.event_type)
    .eq("entity_id", row.entity_id)
    .gte("created_at", desde)
    .limit(RAJADA_LIMITE + 1);
  if (error) return false;
  return ((data as unknown[] | null) ?? []).length > RAJADA_LIMITE;
}
