/**
 * GET   /api/v1/settings/unit-access — o estado do acesso por unidade e a PRÉ-VISUALIZAÇÃO do que mudaria (`admin`)
 * PATCH /api/v1/settings/unit-access — liga ou desliga (`admin`)
 *
 * Spec 263, PR8 (RF-14). O interruptor é `organizations.settings.unit_access.enabled`, desligado por padrão: ESTA é a única porta
 * que o liga. Ligar exige as pendências de segurança do `04-tarefas.md` fechadas (409 `unit_access_blocked_by_pending_security`, com
 * `details.pending`; fonte única em `lib/visibilidade/pendencias-ativacao.ts`) e o isolamento por departamento já ligado (Q-1: a regra por unidade é um degrau acima da de setor, e
 * ligar só um deixaria a organização num meio-termo que ninguém decidiu) e devolve 409 `department_isolation_required` com o
 * que falta. Desligar é sempre permitido. Mandar o valor que já vale não grava nem audita.
 *
 * Mesmo desenho de `settings/department-isolation`: escrita por client ADMIN (a única policy de escrita de `organizations` é de
 * platform admin), gate de papel de fonte confiável, filtro por `id` explícito, merge não destrutivo do jsonb.
 */
import type { NextRequest } from "next/server";

import { requestIdDe } from "@/lib/api/request-id";
import { ApiError } from "@/lib/api/types";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { validateRequest } from "@/lib/schemas";
import { unitAccessSchema, type UnitAccessInput } from "@/lib/schemas/acesso";
import { createAdminClient } from "@/lib/supabase/admin";
import { lerSetorLigado, lerUnidadesLigado } from "@/lib/visibilidade/carregar";
import { PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO, pendenciasAbertas } from "@/lib/visibilidade/pendencias-ativacao";
import { estruturaPronta, lerEstruturaFaltante, type EstruturaFaltante } from "@/lib/visibilidade/estrutura-ativacao";

export const dynamic = "force-dynamic";

type Settings = Record<string, unknown>;

function erroDoBanco(detalhe: string, requestId: string, organizationId: string, idioma: Parameters<typeof traduzir>[1]): Response {
  logger.error("[unit-access] erro do banco", { requestId, organizationId, detalhe });
  return fail("internal_error", traduzir("Erro interno. Tente de novo em instantes.", idioma), 500, { requestId });
}

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = requestIdDe(req);
  const authz = await requireRole("admin", { requestId, resource: "settings_unit_access" });
  if (!authz.ok) return authz.response;
  const { user, org } = authz;

  const admin = createAdminClient();
  const { data, error } = await admin.from("organizations").select("settings").eq("id", org.orgId).maybeSingle();
  if (error) return erroDoBanco(error.message, requestId, org.orgId, user.idioma);
  if (!data) return fail("not_found", traduzir("Organização não encontrada.", user.idioma), 404, { requestId });
  const settings = (data.settings as Settings | null) ?? null;

  const { data: previa, error: ePrevia } = await admin.rpc("fn_unit_access_preview", { p_org: org.orgId });
  if (ePrevia) return erroDoBanco(ePrevia.message, requestId, org.orgId, user.idioma);
  let estrutura: EstruturaFaltante;
  try {
    estrutura = await lerEstruturaFaltante(admin, org.orgId);
  } catch (e) {
    return erroDoBanco(e instanceof Error ? e.message : String(e), requestId, org.orgId, user.idioma);
  }

  return ok(
    {
      enabled: lerUnidadesLigado(settings),
      department_isolation_enabled: lerSetorLigado(settings),
      // As pendências de segurança que travam o "ligar" (fonte única: lib/visibilidade/pendencias-ativacao.ts).
      pending_security: PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO.map(({ id, descricao }) => ({ id, description: descricao })),
      preview: previa,
      // D-4: o que a estrutura precisa ter antes de ligar (lib/visibilidade/estrutura-ativacao.ts).
      missing_structure: estrutura,
    },
    { requestId },
  );
}

export async function PATCH(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);
  const authz = await requireRole("admin", { requestId, resource: "settings_unit_access" });
  if (!authz.ok) return authz.response;
  const { user, org } = authz;

  let input: UnitAccessInput;
  try {
    input = (await validateRequest(unitAccessSchema, req)) as UnitAccessInput;
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.code, err.message, err.status, { details: err.details as Record<string, unknown> | undefined, requestId });
    }
    throw err;
  }

  const admin = createAdminClient();
  const { data: orgRow, error: readErr } = await admin.from("organizations").select("settings").eq("id", org.orgId).maybeSingle();
  if (readErr) return erroDoBanco(readErr.message, requestId, org.orgId, user.idioma);
  if (!orgRow) return fail("not_found", traduzir("Organização não encontrada.", user.idioma), 404, { requestId });

  const atual = (orgRow.settings as Settings | null) ?? {};
  const anterior = lerUnidadesLigado(atual);
  if (anterior === input.enabled) return ok({ enabled: anterior }, { requestId });

  // Ligar exige as pendências de SEGURANÇA fechadas (spec 263, 04-tarefas.md). Vem ANTES do isolamento: com pendência aberta, ligar o
  // isolamento não adianta, e a mensagem certa é a que diz que a regra ainda não é segura para ligar.
  if (input.enabled) {
    const pendentes = pendenciasAbertas();
    if (pendentes.length > 0) {
      return fail(
        "unit_access_blocked_by_pending_security",
        traduzir("O acesso por unidade ainda não pode ser ligado: há pendências de segurança abertas.", user.idioma),
        409,
        { requestId, details: { pending: pendentes } },
      );
    }
  }

  // Ligar exige o isolamento por departamento ligado (Q-1). Nunca liga o outro em silêncio.
  if (input.enabled && !lerSetorLigado(atual)) {
    return fail(
      "department_isolation_required",
      traduzir("Ligue antes o isolamento por departamento. O acesso por unidade vem um degrau acima dele.", user.idioma),
      409,
      { requestId, details: { missing: ["department_isolation"] } },
    );
  }

  // D-4: ligado, a conversa sem departamento (ou de departamento sem unidade) é só do admin. Ligar com a estrutura incompleta faria
  // as conversas desses números sumirem para a equipe em silêncio; o assistente mostra a lista e a rota recusa.
  if (input.enabled) {
    let estrutura: EstruturaFaltante;
    try {
      estrutura = await lerEstruturaFaltante(admin, org.orgId);
    } catch (e) {
      return erroDoBanco(e instanceof Error ? e.message : String(e), requestId, org.orgId, user.idioma);
    }
    if (!estruturaPronta(estrutura)) {
      return fail(
        "unit_access_requires_structure",
        traduzir("Antes de ligar, todo número precisa de departamento e funil de entrada, e todo departamento precisa de unidade.", user.idioma),
        409,
        { requestId, details: { missing: estrutura } },
      );
    }
  }

  const u = atual.unit_access;
  const atualU = u !== null && typeof u === "object" && !Array.isArray(u) ? (u as Settings) : {};
  const { error: updErr } = await admin
    .from("organizations")
    .update({ settings: { ...atual, unit_access: { ...atualU, enabled: input.enabled } } })
    .eq("id", org.orgId);
  if (updErr) return erroDoBanco(updErr.message, requestId, org.orgId, user.idioma);

  void audit({
    action: "unit_access.changed",
    actorUserId: user.id,
    organizationId: org.orgId,
    resourceType: "organization",
    resourceId: org.orgId,
    requestId,
    metadata: { previous: anterior, new: input.enabled },
  });
  return ok({ enabled: input.enabled }, { requestId });
}
