/**
 * GET /api/v1/reports/resumo — o resumo da Central de Gestão (`lib/gestao/resumo.ts`).
 *
 * Piso `manager`: é a visão de quem gere. O recorte do que cada um conta é da RLS (client de sessão), não deste papel: o
 * gerente de uma unidade, com o acesso por unidade ligado, conta só a unidade dele. Filtros: período (7, 30 ou 90 dias),
 * unidade, departamento e pessoa. Leitura: sem audit.
 */
import { type NextRequest } from "next/server";
import { z } from "zod";

import { requestIdDe } from "@/lib/api/request-id";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { lerResumo } from "@/lib/gestao/resumo";
import { janelaDoPeriodo } from "@/lib/reports/atividades";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  days: z.coerce.number().int().refine((d) => [7, 30, 90].includes(d), { message: "Período deve ser 7, 30 ou 90 dias." }).default(30),
  unit_id: z.uuid().optional(),
  department_id: z.uuid().optional(),
  user_id: z.uuid().optional(),
});

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = requestIdDe(req);
  const authz = await requireRole("manager", { requestId, resource: "reports" });
  if (!authz.ok) return authz.response;

  const sp = new URL(req.url).searchParams;
  const parsed = querySchema.safeParse({
    days: sp.get("days") ?? undefined,
    unit_id: sp.get("unit_id") ?? undefined,
    department_id: sp.get("department_id") ?? undefined,
    user_id: sp.get("user_id") ?? undefined,
  });
  if (!parsed.success) {
    return fail("validation_failed", "Query inválida.", 422, {
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
      requestId,
    });
  }

  const { de, ate } = janelaDoPeriodo(parsed.data.days, new Date());
  try {
    const resumo = await lerResumo({
      organizationId: authz.org.orgId,
      de,
      ate,
      unitId: parsed.data.unit_id ?? null,
      departmentId: parsed.data.department_id ?? null,
      userId: parsed.data.user_id ?? null,
    });
    return ok({ window: { from: de.toISOString(), to: ate.toISOString(), days: parsed.data.days }, ...resumo }, { requestId });
  } catch (e) {
    return fail("internal_error", e instanceof Error ? e.message : "Falha ao ler o resumo.", 500, { requestId });
  }
}
