/**
 * POST /api/v1/attendants/heartbeat — sinal de vida do PRÓPRIO atendente (AT-08).
 *
 * Por que existe: `last_heartbeat_at` só era renovado quando alguém LIGAVA o
 * toggle de Online. Nenhum código do navegador voltava a chamá-lo — o
 * `useHeartbeat` da spec 04 §8.2 nunca foi construído, embora o comentário do
 * PATCH de disponibilidade o descreva como existente. O cron `attendant-heartbeat`
 * derruba quem passa de 15min sem sinal; resultado: todo atendente que ficou
 * Online era posto Offline em até 20min COM a aba aberta, e o rodízio por
 * departamento (#297) passava a encontrar o setor vazio.
 *
 * Contrato: renova SÓ `last_heartbeat_at`, SÓ da linha do próprio usuário, SÓ se
 * ela já estiver `is_available=true`. Nunca liga ninguém (quem liga é o PATCH, que
 * audita) e nunca cria linha — um sinal de vida sem decisão de entrar na roleta
 * não pode fazer o atendente receber conversa.
 *
 * Sem audit, de propósito: é a mesma classe do cron vazio (CLAUDE.md › Audit log).
 * 1 batida/min/atendente seriam ~43 mil linhas/mês/pessoa numa tabela append-only
 * com retenção de anos, e nada mudou no sistema. A MUDANÇA (ligar/desligar) segue
 * auditada pelo PATCH, e o auto-offline pelo cron quando varre alguém.
 *
 * org_id e user_id de fonte confiável (cookie/JWT), NUNCA do body.
 */
import type { NextRequest } from "next/server";

import { requestIdDe } from "@/lib/api/request-id";
import { ok, fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest): Promise<Response> {
  // Quem acompanha a conta por suporte não pode manter o atendente "vivo" por ele.
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);

  const authz = await requireRole("agent", {
    requestId,
    resource: "attendant_availability",
    expediente: { isenta: "o atendente gerencia a própria disponibilidade" },
  });
  if (!authz.ok) return authz.response;
  const { user, org } = authz;

  const supabase = await createClient();
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("attendant_availability")
    .update({ last_heartbeat_at: now })
    .eq("organization_id", org.orgId)
    .eq("user_id", user.id)
    .eq("is_available", true)
    .select("user_id");

  if (error) return fail("internal_error", error.message, 500, { requestId });

  // `renewed=false` = o atendente está Offline (ou nunca configurou): nada a renovar.
  return ok({ renewed: (data?.length ?? 0) > 0 }, { requestId });
}
