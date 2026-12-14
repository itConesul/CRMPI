/**
 * POST /api/v1/contacts/resolve — "esta pessoa / esta empresa já existe?" (spec negocio-como-centro, RF-4 e RF-5).
 *
 * É POST, não GET, de propósito: CPF em query string vazaria em log de proxy (CLAUDE.md). NÃO muta nada, então não
 * audita; ainda assim leva `requireSupportWrite` porque o acompanhamento de suporte não deve consultar identidade
 * em nome do cliente (e é o que o gate `suporte-cobertura-de-efeitos` exige de todo POST).
 *
 * Respeita a visibilidade: roda com o cliente de SESSÃO, então a pessoa fora do alcance do usuário NÃO aparece. O CPF
 * dela vira só `fora_do_alcance` (sem id e sem nome — D6). Nenhum valor de identidade é devolvido nem logado.
 * `organization_id` vem da sessão, nunca do corpo.
 */
import type { NextRequest } from "next/server";
import { z } from "zod";

import { requestIdDe } from "@/lib/api/request-id";
import { ApiError } from "@/lib/api/types";
import { ok, fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { resolverEmpresa } from "@/lib/companies/resolver-empresa";
import { resolverIdentidade, ordemDeIdentidade } from "@/lib/contacts/resolver-identidade";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { validateRequest } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const texto = (max: number) => z.string().trim().min(1).max(max).nullable().optional();

export const resolverBodySchema = z
  .object({
    /** O funil dita a ORDEM da identidade (`settings.identity_resolution`); sem ele vale o padrão. */
    pipeline_id: z.string().uuid().nullable().optional(),
    person: z.object({ cpf: texto(32), phone: texto(32), email: texto(320) }).optional(),
    company: z.object({ cnpj: texto(32), name: texto(200) }).optional(),
  })
  .refine((v) => v.person !== undefined || v.company !== undefined, {
    message: "informe person e/ou company",
  });

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);

  const authz = await requireRole("agent", { requestId, resource: "contacts" });
  if (!authz.ok) return authz.response;
  const { org } = authz;

  let input: z.infer<typeof resolverBodySchema>;
  try {
    input = await validateRequest(resolverBodySchema, req);
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.code, err.message, err.status, {
        details: err.details as Record<string, unknown> | undefined,
        requestId,
      });
    }
    throw err;
  }

  const supabase = await createClient();

  try {
    let ordem = ordemDeIdentidade(null);
    if (input.pipeline_id) {
      const { data } = await supabase
        .from("crm_pipelines")
        .select("settings")
        .eq("id", input.pipeline_id)
        .eq("organization_id", org.orgId)
        .maybeSingle();
      ordem = ordemDeIdentidade((data as { settings?: unknown } | null)?.settings);
    }

    const person = input.person ? await resolverIdentidade(supabase, org.orgId, input.person, ordem) : undefined;
    const company = input.company ? await resolverEmpresa(supabase, org.orgId, input.company) : undefined;

    return ok({ person, company }, { requestId });
  } catch {
    // Sem a mensagem do erro, de propósito: ela pode carregar o valor consultado (CPF, telefone, e-mail).
    return fail("internal_error", "Não foi possível consultar agora.", 500, { requestId });
  }
}
