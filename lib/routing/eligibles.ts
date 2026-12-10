/**
 * Carregador reutilizável de atendentes elegíveis (G5-02/G5-03 → G6-01/INB-12).
 *
 * A lógica de "quem pode receber uma conversa agora" (disponível ∧ dentro do
 * horário ∧ com folga) vivia inline no worker de roteamento. G6-01 unifica: o
 * mesmo cálculo alimenta o worker (cron), o handoff v2 (crm_request_human_handoff)
 * e o crm_get_queue_status — UM algoritmo, não três divergentes.
 *
 * O client é injetado (worker passa admin; tools MCP passam ctx.supabase admin),
 * mantendo a org-scoping explícita em toda query (service role bypassa RLS).
 */
import type { Json } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";

import { isAttendantEligible, OPEN_LOAD_STATUSES } from "./eligibility";
import type { RoutingCandidate } from "./decide";
import { carregarExpediente } from "@/lib/expediente/carregar";
import { carregarContexto } from "@/lib/visibilidade/carregar";
import { availabilityScheduleSchema } from "@/lib/schemas/routing";

export type RoutingScope =
  /**
   * `departmentId` é o departamento da CONVERSA e é OBRIGATÓRIO (`null` = conversa sem departamento): quem chama sem
   * informá-lo não compila, em vez de cair sem aviso no departamento do número (spec 68, PRD-02).
   */
  | { kind: "conversation_channel"; channelSessionId: string; departmentId: string | null }
  | { kind: "organization_summary" };
export class InvalidRoutingChannel extends Error {
  constructor() { super("routing_channel_invalid"); }
}

/** Elegíveis = disponíveis ∧ dentro do horário ∧ com folga (carga < capacidade). */
export async function loadEligibleAttendants(
  supabase: SupabaseClient,
  organizationId: string,
  now: Date,
  scope: RoutingScope,
): Promise<RoutingCandidate[]> {
  let allowed: Set<string> | null = null;
  if (scope.kind === "conversation_channel") {
    const { data: channel, error: channelError } = await supabase.from("channel_sessions")
      .select("id, department_id").eq("organization_id", organizationId).eq("id", scope.channelSessionId).maybeSingle();
    if (channelError) throw new Error(channelError.message);
    if (!channel) throw new InvalidRoutingChannel();
    // O número pertence a um departamento (spec 263, PR2): o rodízio só considera quem é DESSE departamento. Departamento
    // sem ninguém disponível devolve vazio: a conversa fica na fila em vez de ir para quem não é do setor.
    let departamentoQueVale = (channel as { department_id?: string | null }).department_id ?? null;
    // Spec 68 (Q-3): com o isolamento ligado, o departamento da CONVERSA substitui o do número — é ele que decide quem
    // a vê (#67). Substitui, não soma: somar deixaria elegível só quem é dos dois. O interruptor só é lido quando a
    // conversa tem departamento, e uma falha de leitura lança (RNF-02): o distribuidor reagenda em vez de chutar.
    if (scope.departmentId) {
      const contexto = await carregarContexto(supabase, organizationId);
      if (contexto.setorLigado) departamentoQueVale = scope.departmentId;
    }
    if (departamentoQueVale) {
      const { data: doSetor, error: setorError } = await supabase.from("department_members")
        .select("user_id").eq("organization_id", organizationId).eq("department_id", departamentoQueVale);
      if (setorError) throw new Error(setorError.message);
      allowed = new Set(((doSetor ?? []) as Array<{ user_id: string }>).map((m) => m.user_id));
      if (allowed.size === 0) return [];
    }
    const { data: policy, error: policyError } = await supabase.from("channel_routing_policies")
      .select("id").eq("organization_id", organizationId).eq("channel_session_id", scope.channelSessionId).maybeSingle();
    if (policyError) throw new Error(policyError.message);
    if (policy) {
      const { data: responsibles, error } = await supabase.from("channel_routing_responsibles")
        .select("user_id").eq("organization_id", organizationId).eq("policy_id", policy.id);
      if (error) throw new Error(error.message);
      const dosResponsaveis = new Set((responsibles ?? []).map((r: { user_id: string }) => r.user_id));
      // Policy existente vazia é restrição explícita, não ausência de configuração. Com departamento no número, vale a
      // INTERSEÇÃO: responsável da política que também é do setor.
      allowed = allowed === null ? dosResponsaveis : new Set([...dosResponsaveis].filter((u) => allowed!.has(u)));
      if (allowed.size === 0) return [];
    }
  }
  const { data: members, error: memberError } = await supabase.from("user_organizations")
    .select("user_id, role").eq("organization_id", organizationId).is("revoked_at", null)
    .in("role", ["agent", "manager", "admin"]);
  if (memberError) throw new Error(memberError.message);
  const membersTyped = (members ?? []) as Array<{ user_id: string; role?: string }>;
  const active = new Set(membersTyped.map((r) => r.user_id));
  const roleByUser = new Map(membersTyped.map((r) => [r.user_id, r.role] as const));
  const { data: avail, error: availabilityError } = await supabase
    .from("attendant_availability").select("user_id, capacity, schedule")
    .eq("organization_id", organizationId).eq("is_available", true);
  if (availabilityError) throw new Error(availabilityError.message);
  const rows = ((avail ?? []) as Array<{ user_id: string; capacity: number; schedule: unknown }>)
    .filter((r) => active.has(r.user_id) && (allowed === null || allowed.has(r.user_id)));
  if (rows.length === 0) return [];

  const userIds = rows.map((r) => r.user_id);

  // Carga atual: conversas abertas atribuídas, contadas por dono (1 query).
  const { data: openConvs, error: loadError } = await supabase
    .from("conversations")
    .select("assigned_to_user_id")
    .eq("organization_id", organizationId)
    .in("assigned_to_user_id", userIds)
    .in("status", OPEN_LOAD_STATUSES as unknown as string[]);
  if (loadError) throw new Error(loadError.message);
  const loadByUser = new Map<string, number>();
  for (const c of (openConvs ?? []) as Array<{ assigned_to_user_id: string | null }>) {
    if (c.assigned_to_user_id) {
      loadByUser.set(c.assigned_to_user_id, (loadByUser.get(c.assigned_to_user_id) ?? 0) + 1);
    }
  }

  // Última atribuição recebida (rodízio real, sem coluna de estado).
  let history = supabase
    .from("conversation_assignment_events")
    .select("to_user_id, created_at, conversations!inner(organization_id, channel_session_id)")
    .eq("organization_id", organizationId)
    .in("to_user_id", userIds)
    .order("created_at", { ascending: false });
  if (scope.kind === "conversation_channel") {
    history = history.eq("conversations.organization_id", organizationId)
      .eq("conversations.channel_session_id", scope.channelSessionId);
  }
  const { data: assignEvents, error: historyError } = await history;
  if (historyError) throw new Error(historyError.message);
  const lastAssignedByUser = new Map<string, number>();
  for (const e of (assignEvents ?? []) as Array<{ to_user_id: string | null; created_at: string }>) {
    if (e.to_user_id && !lastAssignedByUser.has(e.to_user_id)) {
      lastAssignedByUser.set(e.to_user_id, new Date(e.created_at).getTime());
    }
  }

  // Expediente da organização (RF-12): lido UMA vez por chamada, não por atendente. Ausente ou
  // ilegível = sem restrição (falha aberta), então uma org sem `business_hours` roteia como antes.
  // **Só o `agent` é alcançado** (RF-12 e RF-6): `admin` e `manager` nunca são barrados pelo
  // expediente, então continuam elegíveis fora do horário — o expediente é passado só às linhas
  // cuja role é `agent`.
  const expediente = await carregarExpediente(supabase, organizationId);

  const candidates: RoutingCandidate[] = [];
  for (const r of rows) {
    const currentLoad = loadByUser.get(r.user_id) ?? 0;
    const schedule = availabilityScheduleSchema.parse(r.schedule ?? {});
    const eligible = isAttendantEligible(
      {
        isAvailable: true,
        capacity: r.capacity,
        currentLoad,
        schedule,
        expediente: roleByUser.get(r.user_id) === "agent" ? expediente : null,
      },
      now,
    );
    if (eligible) {
      candidates.push({
        userId: r.user_id,
        currentLoad,
        scheduleSnapshot: r.schedule as Json,
        lastAssignedAt: lastAssignedByUser.get(r.user_id) ?? null,
      });
    }
  }
  return candidates;
}
