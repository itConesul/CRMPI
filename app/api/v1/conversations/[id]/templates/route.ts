/**
 * GET /api/v1/conversations/[id]/templates — os modelos aprovados do número DESTA conversa (#71, RF-03).
 *
 * Existe separada de `/channels/templates` (que é da tela de Conexões e exige `admin`): quem precisa de um modelo para
 * reabrir a conversa é quem atende. Tudo é lido com o cliente de SESSÃO — a RLS aplica a organização e o setor, e a
 * conversa que a pessoa não vê é 404.
 */
import type { NextRequest } from "next/server";
import { z } from "zod";

import { requestIdDe } from "@/lib/api/request-id";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { camposDoModelo, type ModeloDaConversa } from "@/lib/channels/modelos-na-tela";
import { fonteDeTemplates } from "@/lib/channels/templates-fonte";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const requestId = requestIdDe(req);
  const authz = await requireRole("agent", { requestId, resource: "conversations" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const orgId = authz.org.orgId; // do cookie validado, nunca da URL

  const naoAchou = () => fail("not_found", t("Conversa não encontrada."), 404, { requestId });
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return naoAchou();

  const erro500 = (detalhe: string) => {
    logger.error("[conversation.templates] leitura falhou", { requestId, organizationId: orgId, detalhe });
    return fail("internal_error", t("Não consegui carregar os modelos."), 500, { requestId });
  };

  const supabase = await createClient();
  const { data: conversa, error: erroDaConversa } = await supabase
    .from("conversations")
    .select("channel_session_id, channel_sessions:channel_session_id(provider)")
    .eq("organization_id", orgId)
    .eq("id", id.data)
    .maybeSingle();
  if (erroDaConversa) return erro500(erroDaConversa.message);
  if (!conversa) return naoAchou();

  const { channel_session_id: numero, channel_sessions: canal } = conversa as unknown as {
    channel_session_id: string;
    channel_sessions: { provider: string } | null;
  };
  // Canal que manda texto a qualquer hora não tem modelo: nem as linhas antigas, sem número, são dele.
  if (fonteDeTemplates(canal?.provider) === null) return ok({ templates: [] }, { requestId });

  const { data, error } = await supabase
    .from("meta_templates")
    .select("name, language, status, parameter_format, components")
    .eq("organization_id", orgId)
    // Sem número = espelho de instalação anterior à coluna (migration 0144).
    .or(`channel_session_id.eq.${numero},channel_session_id.is.null`)
    .order("name");
  if (error) return erro500(error.message);

  const templates: ModeloDaConversa[] = (data ?? [])
    .filter((m) => String(m.status).toUpperCase() === "APPROVED")
    .map((m) => ({
      name: m.name as string,
      language: m.language as string,
      components: Array.isArray(m.components) ? (m.components as unknown[]) : [],
      slots: camposDoModelo(
        {
          name: m.name as string,
          language: m.language as string,
          parameter_format: m.parameter_format as string,
          components: m.components,
        },
        t,
      ),
    }));

  return ok({ templates }, { requestId });
}
