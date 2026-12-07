/**
 * GET   /api/v1/settings/department-isolation — lê o interruptor do isolamento por setor (`admin`)
 * PATCH /api/v1/settings/department-isolation — liga ou desliga (`admin`)
 *
 * PRD-01 (#67, T5d). O interruptor é `organizations.settings.department_isolation.enabled`, desligado por padrão (Q-3 da
 * T3.4). Até esta rota ele só era LIDO (`lib/visibilidade/carregar.ts`, e a função SQL da T4b o lerá): sem um escritor o
 * isolamento por setor nunca entraria em vigor. Sem migration: o valor mora no jsonb que já existe, como o expediente.
 *
 * A escrita em `organizations` vai pelo client ADMIN pela mesma razão de `settings/expediente`: a única policy de escrita
 * da tabela é de platform admin, e o `UPDATE` de um admin comum casaria ZERO linhas e devolveria sucesso. O gate é o de
 * cima (papel resolvido de fonte confiável) e o filtro por `id` é explícito. A leitura do valor usa `lerSetorLigado`, a
 * MESMA função que o servidor usa para decidir: só o booleano `true` liga.
 *
 * Mandar o valor que já está em vigor não grava nem audita: não houve efeito.
 */
import type { NextRequest } from "next/server";

import { requestIdDe } from "@/lib/api/request-id";
import { ApiError } from "@/lib/api/types";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { validateRequest } from "@/lib/schemas";
import { departmentIsolationSchema, type DepartmentIsolation } from "@/lib/schemas/departments";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { lerSetorLigado, lerUnidadesLigado } from "@/lib/visibilidade/carregar";

export const dynamic = "force-dynamic";

type Settings = Record<string, unknown>;

/** 500 com frase fixa: o texto do banco fica no log, nunca na resposta. */
function erroDoBanco(detalhe: string, ctx: { requestId: string; organizationId: string; idioma: Idioma }): Response {
  logger.error("[department-isolation] erro do banco", { requestId: ctx.requestId, organizationId: ctx.organizationId, detalhe });
  return fail("internal_error", traduzir("Erro interno. Tente de novo em instantes.", ctx.idioma), 500, { requestId: ctx.requestId });
}

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = requestIdDe(req);
  const authz = await requireRole("admin", { requestId, resource: "settings_department_isolation" });
  if (!authz.ok) return authz.response;

  const { data, error } = await (await createClient())
    .from("organizations")
    .select("settings")
    .eq("id", authz.org.orgId)
    .maybeSingle();
  if (error) return erroDoBanco(error.message, { requestId, organizationId: authz.org.orgId, idioma: authz.user.idioma });
  if (!data) {
    return fail("not_found", traduzir("Organização não encontrada.", authz.user.idioma), 404, { requestId });
  }
  return ok({ enabled: lerSetorLigado((data.settings as Settings | null) ?? null) }, { requestId });
}

export async function PATCH(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);
  const authz = await requireRole("admin", { requestId, resource: "settings_department_isolation" });
  if (!authz.ok) return authz.response;
  const { user, org } = authz;

  let input: DepartmentIsolation;
  try {
    input = (await validateRequest(departmentIsolationSchema, req)) as DepartmentIsolation;
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.code, err.message, err.status, {
        details: err.details as Record<string, unknown> | undefined,
        requestId,
      });
    }
    throw err;
  }

  const admin = createAdminClient();
  const { data: orgRow, error: readErr } = await admin
    .from("organizations")
    .select("settings")
    .eq("id", org.orgId)
    .maybeSingle();
  if (readErr) return erroDoBanco(readErr.message, { requestId, organizationId: org.orgId, idioma: user.idioma });
  if (!orgRow) {
    return fail("not_found", traduzir("Organização não encontrada.", user.idioma), 404, { requestId });
  }

  const atual = (orgRow.settings as Settings | null) ?? {};
  const anterior = lerSetorLigado(atual);
  if (anterior === input.enabled) return ok({ enabled: anterior }, { requestId });

  // O acesso por unidade vem um degrau ACIMA do isolamento por setor (Q-1): ligar a unidade exige o setor ligado, então o
  // setor não se desliga por baixo dela. A saída é desligar a unidade primeiro (Configurações › Acesso por unidade).
  if (!input.enabled && lerUnidadesLigado(atual)) {
    return fail(
      "unit_access_requires_department_isolation",
      traduzir("O acesso por unidade está ligado e depende do isolamento por departamento. Desligue antes o acesso por unidade.", user.idioma),
      409,
      { requestId, details: { blocked_by: ["unit_access"] } },
    );
  }

  // Merge não-destrutivo: preserva `routing`, `visibility_mode`, `business_hours`… e as outras chaves do próprio
  // `department_isolation`. Um valor malformado nessa chave (string, por exemplo) é substituído por um objeto válido.
  const iso = atual.department_isolation;
  const atualIso = iso !== null && typeof iso === "object" && !Array.isArray(iso) ? (iso as Settings) : {};
  const { error: updErr } = await admin
    .from("organizations")
    .update({ settings: { ...atual, department_isolation: { ...atualIso, enabled: input.enabled } } })
    .eq("id", org.orgId);
  if (updErr) return erroDoBanco(updErr.message, { requestId, organizationId: org.orgId, idioma: user.idioma });

  void audit({
    action: "department_isolation.changed",
    actorUserId: user.id,
    organizationId: org.orgId,
    resourceType: "organization",
    resourceId: org.orgId,
    requestId,
    // Antes e depois: é uma regra que muda o que as pessoas veem, então quem revisa o audit precisa ver o que mudou.
    metadata: { previous: anterior, new: input.enabled },
  });

  return ok({ enabled: input.enabled }, { requestId });
}
