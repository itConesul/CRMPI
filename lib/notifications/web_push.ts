import type { SupabaseClient } from "@supabase/supabase-js";
import webpush from "web-push";

import { createAdminClient } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";
import { env } from "@/lib/env";
import { endpointPermitido, hostParaLog } from "./endpoint-permitido";
import { vapidPronto, vapidPublica, vapidSubject } from "./vapid";
import type { PushPayload } from "./push_payload";

/** Uma inscrição de push, já ligada a quem a fez. */
export type Assinante = {
  id: string;
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

type Admin = Pick<SupabaseClient, "from">;

/**
 * Envia a quem foi DECIDIDO que recebe. Não existe envio que aceite só a organização: foi essa forma que tornou fácil
 * mandar o texto de uma conversa a quem não podia lê-la. Quem monta a lista é `destinatarios.ts`.
 *
 * `organizationId` vem junto da lista para o log de destino recusado e para limpar só dentro da organização.
 */
export async function enviarPushAosAssinantes(
  organizationId: string,
  assinantes: readonly Assinante[],
  payload: PushPayload,
  admin: Admin = createAdminClient(),
): Promise<{ sent: number; gone: number }> {
  if (!vapidPronto()) return { sent: 0, gone: 0 };
  if (assinantes.length === 0) return { sent: 0, gone: 0 };

  webpush.setVapidDetails(vapidSubject(), vapidPublica()!, env.VAPID_PRIVATE_KEY.trim());

  let sent = 0;
  let gone = 0;
  const body = JSON.stringify(payload);

  await Promise.all(
    assinantes.map(async (a) => {
      // Linha gravada antes da regra (#165): fica no banco, mas não gera requisição.
      const endpoint = endpointPermitido(a.endpoint, env.PUSH_ENDPOINT_HOSTS_EXTRA);
      if (!endpoint) {
        logger.warn("web_push_endpoint_recusado", {
          host: hostParaLog(a.endpoint),
          organizationId,
          subscriptionId: a.id,
        });
        return;
      }
      try {
        await webpush.sendNotification({ endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, body);
        sent += 1;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          gone += 1;
          await admin.from("push_subscriptions").delete().eq("id", a.id).eq("organization_id", organizationId);
          return;
        }
        logger.warn("web_push_send_failed", { status: status ?? 0 });
      }
    }),
  );

  return { sent, gone };
}

/**
 * Envia a UM usuário, e só se ele ainda é membro ATIVO da organização (RF-3): `lead.assigned`, `lead.won` e `lead.lost`
 * vão por aqui, e a inscrição de um ex-membro continua no banco depois da revogação. Falha fechada: se não consegue ler o
 * vínculo, não envia.
 */
export async function enviarPushAoUsuario(
  organizationId: string,
  userId: string,
  payload: PushPayload,
  admin: Admin = createAdminClient(),
): Promise<{ sent: number; gone: number }> {
  if (!vapidPronto()) return { sent: 0, gone: 0 };

  const { data: vinculo, error: vinculoErr } = await admin
    .from("user_organizations")
    .select("user_id")
    .eq("organization_id", organizationId)
    .eq("user_id", userId)
    .is("revoked_at", null)
    .maybeSingle();
  if (vinculoErr) {
    logger.warn("push_vinculo_ilegivel", { organizationId, detail: vinculoErr.message });
    return { sent: 0, gone: 0 };
  }
  if (!vinculo) return { sent: 0, gone: 0 };

  const { data, error } = await admin
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh, auth")
    .eq("organization_id", organizationId)
    .eq("user_id", userId);
  if (error) {
    logger.warn("push_subscriptions_user_list_failed", { detail: error.message });
    return { sent: 0, gone: 0 };
  }
  const assinantes = ((data ?? []) as Array<{ id: string; user_id: string; endpoint: string; p256dh: string; auth: string }>).map(
    (l) => ({ id: l.id, userId: l.user_id, endpoint: l.endpoint, p256dh: l.p256dh, auth: l.auth }),
  );
  return enviarPushAosAssinantes(organizationId, assinantes, payload, admin);
}
