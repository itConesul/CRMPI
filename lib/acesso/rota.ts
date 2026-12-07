/**
 * Casca comum das rotas de vínculo de acesso (spec 263, PR3): papel, id válido e tradução de `ApiError`.
 * A guarda de suporte (`requireSupportWrite`) fica em CADA handler que escreve — é o que o teste de cobertura lê.
 */
import type { NextRequest } from "next/server";
import { z } from "zod";

import { requestIdDe } from "@/lib/api/request-id";
import { ApiError } from "@/lib/api/types";
import { fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";

import type { VinculoCtx } from "./vinculos";

export async function comVinculo(
  req: NextRequest,
  params: Promise<Record<string, string>>,
  chave: string,
  papel: "manager" | "admin",
  recurso: string,
  fazer: (ctx: VinculoCtx, id: string, requestId: string) => Promise<Response>,
): Promise<Response> {
  const requestId = requestIdDe(req);
  const authz = await requireRole(papel, { requestId, resource: recurso });
  if (!authz.ok) return authz.response;
  const id = (await params)[chave];
  if (!id || !z.uuid().safeParse(id).success) {
    return fail("not_found", traduzir("Não encontrado.", authz.user.idioma), 404, { requestId });
  }
  try {
    return await fazer(
      { organizationId: authz.org.orgId, userId: authz.user.id, requestId, idioma: authz.user.idioma },
      id,
      requestId,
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
