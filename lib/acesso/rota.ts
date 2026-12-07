/**
 * Casca comum das rotas de vínculo de acesso (spec 263, PR3): id válido e tradução de `ApiError`.
 * O papel (`requireRole`) e a guarda de suporte (`requireSupportWrite`) ficam em CADA rota — é o que os testes de
 * cobertura (expediente, suporte) leem no corpo do handler.
 */
import { z } from "zod";

import { ApiError } from "@/lib/api/types";
import { fail } from "@/lib/api/wrappers";
import type { RoleCheck } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";

import type { VinculoCtx } from "./vinculos";

export async function comVinculo(
  requestId: string,
  authz: Extract<RoleCheck, { ok: true }>,
  params: Promise<Record<string, string>>,
  chave: string,
  fazer: (ctx: VinculoCtx, id: string) => Promise<Response>,
): Promise<Response> {
  const id = (await params)[chave];
  if (!id || !z.uuid().safeParse(id).success) {
    return fail("not_found", traduzir("Não encontrado.", authz.user.idioma), 404, { requestId });
  }
  try {
    return await fazer(
      { organizationId: authz.org.orgId, userId: authz.user.id, requestId, idioma: authz.user.idioma },
      id,
    );
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.code, err.message, err.status, {
        details: err.details as Record<string, unknown> | undefined,
        requestId,
      });
    }
    throw err;
  }
}
