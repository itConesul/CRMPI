/**
 * POST /api/v1/contacts/[id]/cpf/reveal — revela o CPF completo de UM contato.
 *
 * É POST e não GET porque revelar TEM EFEITO: grava auditoria. `manager`+ e com motivo escrito
 * (`lib/contacts/cpf-papeis.ts`). Quem não pode recebe 403 e a tentativa também é auditada
 * (`contact.cpf_reveal_denied`) — por isso a rota autentica com o piso (`viewer`) e deixa o handler
 * decidir: `requireRole("manager")` negaria antes de a nossa auditoria existir.
 *
 * Sessão de suporte somente-leitura não revela (`requireSupportWrite`). A resposta não é cacheável.
 */
import { type NextRequest } from "next/server";

import { revealCpfHandler } from "@/app/api/v1/contacts/_handler";
import { requestIdDe } from "@/lib/api/request-id";
import { ApiError } from "@/lib/api/types";
import { ok, fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { cpfRevealSchema, validateRequest } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);
  const { id } = await ctx.params;

  const authz = await requireRole("viewer", { requestId, resource: "contacts" });
  if (!authz.ok) return authz.response;
  const { user, org } = authz;

  let input;
  try {
    input = await validateRequest(cpfRevealSchema, req);
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.code, err.message, err.status, {
        details: err.details as Record<string, unknown> | undefined,
        requestId,
      });
    }
    throw err;
  }

  try {
    const result = await revealCpfHandler(
      await createClient(),
      {
        organization_id: org.orgId,
        actor: { type: "user", id: user.id, role: org.role },
        requestId,
        idioma: user.idioma,
      },
      { contactId: id, purpose: input.purpose },
    );
    const res = ok(result, { requestId });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.code, err.message, err.status, { requestId, details: err.details });
    }
    throw err;
  }
}
