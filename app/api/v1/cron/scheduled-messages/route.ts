/**
 * GET/POST /api/v1/cron/scheduled-messages — dispara as mensagens agendadas vencidas (#71, spec B, RF-12).
 *
 * Roda a cada minuto no `scheduler`. A regra inteira vive em `lib/mensagens-agendadas/disparador.ts`; aqui só há
 * a borda: autenticação, a execução e a auditoria condicionada a efeito.
 *
 * Auth: mesmo contrato dos demais crons (Bearer INTERNAL_CRON_SECRET|INTERNAL_SECRET, fail-closed).
 */
import type { NextRequest } from "next/server";

import { requestIdDe } from "@/lib/api/request-id";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { dispararAgendadas, houveEfeito } from "@/lib/mensagens-agendadas/disparador";
import { portasDeProducao } from "@/lib/mensagens-agendadas/portas";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = requestIdDe(req);

  const auth = req.headers.get("authorization") ?? "";
  const provided = auth.startsWith("Bearer ") ? auth.slice("Bearer ".length).trim() : "";
  const accepted = [env.INTERNAL_CRON_SECRET, env.INTERNAL_SECRET].filter(Boolean);
  if (accepted.length === 0 || !provided || !accepted.includes(provided)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }

  let resultado;
  try {
    resultado = await dispararAgendadas(portasDeProducao(createAdminClient(), requestId), new Date(), (evento, dados) =>
      logger.warn(`[scheduled-messages] ${evento}`, { ...dados, requestId }),
    );
  } catch (err) {
    logger.error("[scheduled-messages] rodada falhou", { error: err instanceof Error ? err.message : String(err), requestId });
    return fail("internal_error", "Failed to dispatch scheduled messages.", 500, { requestId });
  }

  // Rodada que não enviou, não falhou nem cancelou nada não é mutação e não audita (RNF-13).
  if (houveEfeito(resultado)) {
    void audit({
      action: "scheduled_message.dispatch_run",
      organizationId: null,
      bypassedRls: true,
      metadata: resultado as unknown as Record<string, unknown>,
      requestId,
    });
  }

  return ok(resultado, { requestId });
}

export async function GET(req: NextRequest): Promise<Response> {
  return handle(req);
}

export async function POST(req: NextRequest): Promise<Response> {
  return handle(req);
}
