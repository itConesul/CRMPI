/**
 * GET /api/v1/conversation-tags — vocabulário canônico de tags de conversa da
 * org ativa (spec 13 §3.3, G3-05). Sugestões para o inbox. `data` é `string[]`; as
 * cores (PRD-06 / #72, T4) vão em `meta.colors`, para não quebrar quem já lê a rota.
 *
 * PUT /api/v1/conversation-tags — grava o vocabulário e as cores (`manager`+).
 * Corpo `{ tags: string[], colors: Record<string, "#rrggbb"> }`; a cor só pode ser
 * da paleta. A lista segue em `settings.canonical_conversation_tags` (formato
 * antigo, RNF-01) e as cores em `settings.conversation_tag_colors`; as demais
 * chaves de `settings` são preservadas (RNF-02). Retirar uma etiqueta do
 * vocabulário NÃO a retira das conversas.
 *
 * Server route (não query browser-supabase direta): o cookie de sessão é
 * HttpOnly, então o client do browser não lê a sessão — leitura autenticada
 * passa pelo servidor, mesmo padrão do board de pipelines.
 */
import type { NextRequest } from "next/server";

import { requestIdDe } from "@/lib/api/request-id";
import { ok, fail } from "@/lib/api/wrappers";
import { ApiError } from "@/lib/api/types";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { lerMapaDeCores } from "@/lib/conversas/cores-da-etiqueta";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { validateRequest } from "@/lib/schemas";
import {
  canonicalConversationTagsSchema,
  conversationTagVocabularyInputSchema,
} from "@/lib/schemas/settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest): Promise<Response> {
  const requestId = requestIdDe(_req);
  const authz = await requireRole("viewer", { requestId, resource: "conversations" });
  if (!authz.ok) return authz.response;
  const { org: activeOrg } = authz;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("organizations")
    .select("settings")
    .eq("id", activeOrg.orgId)
    .maybeSingle();
  if (error) return fail("internal_error", error.message, 500, { requestId });

  const settings = (data?.settings as Record<string, unknown> | null) ?? {};
  const tags = canonicalConversationTagsSchema.parse(settings["canonical_conversation_tags"] ?? []);
  const colors = lerMapaDeCores(settings["conversation_tag_colors"]);
  return ok(tags, { requestId, meta: { colors } });
}

export async function PUT(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);
  const authz = await requireRole("manager", { requestId, resource: "conversation_tags" });
  if (!authz.ok) return authz.response;
  const { user, org } = authz;

  let input;
  try {
    input = await validateRequest(conversationTagVocabularyInputSchema, req);
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.code, err.message, err.status, {
        details: err.details as Record<string, unknown> | undefined,
        requestId,
      });
    }
    throw err;
  }

  // Client ADMIN pela mesma razão de `settings/expediente`: a única policy de escrita de `organizations` é de
  // platform admin, e o UPDATE de um manager comum casaria ZERO linhas e devolveria sucesso. O gate é o de cima
  // (papel resolvido de fonte confiável) e o filtro por `organization_id` é explícito.
  const admin = createAdminClient();
  const { data: orgRow, error: readErr } = await admin
    .from("organizations")
    .select("settings")
    .eq("id", org.orgId)
    .maybeSingle();
  if (readErr) return fail("internal_error", readErr.message, 500, { requestId });

  // Merge não-destrutivo (RNF-02): preserva `routing`, `business_hours`, `branding`, `security`…
  const atual = (orgRow?.settings as Record<string, unknown> | null) ?? {};
  const antes = {
    tags: canonicalConversationTagsSchema.parse(atual["canonical_conversation_tags"] ?? []),
    colors: lerMapaDeCores(atual["conversation_tag_colors"]),
  };
  const { error: updErr } = await admin
    .from("organizations")
    .update({
      settings: {
        ...atual,
        canonical_conversation_tags: input.tags,
        conversation_tag_colors: input.colors,
      },
    })
    .eq("id", org.orgId);
  if (updErr) return fail("internal_error", updErr.message, 500, { requestId });

  void audit({
    action: "conversation.tag_vocabulary_changed",
    actorUserId: user.id,
    organizationId: org.orgId,
    resourceType: "organization",
    resourceId: org.orgId,
    requestId,
    // Antes e depois, para quem revisa o audit ver O QUE mudou e não só que mudou.
    metadata: { previous: antes, new: input },
  });

  return ok(input.tags, { requestId, meta: { colors: input.colors } });
}
