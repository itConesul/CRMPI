/**
 * As portas de produção do disparador (#71, spec B): a ÚNICA peça que conhece Supabase e o handler de envio.
 *
 * Roda com o cliente admin (o cron não tem sessão), então TODA consulta filtra `organization_id` da própria linha
 * agendada — nunca de entrada externa.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { sendMessageHandler } from "@/app/api/v1/messages/_handler";
import { adiarAteAJanelaAbrir } from "@/lib/automation/janela-do-canal";
import { montaAvisoDeConversa } from "@/lib/inbox/aviso-de-conversa";
import { logger } from "@/lib/logger";
import { ehRecusaDeJanela } from "@/lib/messaging/recusa-de-janela";
import { podeVerConversa } from "@/lib/visibilidade/regra";
import { carregarAtores, carregarContexto } from "@/lib/visibilidade/carregar";

import type { AgendadaVencida, ConversaDoEnvio, Portas } from "./disparador";
import { FRASE_DO_MOTIVO, type MotivoAgendada } from "./vocabulario";

const COLUNAS = "id, organization_id, conversation_id, author_user_id, body, scheduled_for, created_at";

interface ConversaLida {
  assigned_to_user_id: string | null;
  department_id: string | null;
  last_inbound_at: string | null;
  channel_session_id: string | null;
  contacts: { is_blocked: boolean | null; is_anonymized: boolean | null } | null;
  channel_sessions: { provider: string | null; archived_at?: string | null } | null;
}

export function portasDeProducao(admin: SupabaseClient, requestId: string): Portas {
  return {
    async encerrarPresas(corte, agora) {
      const { data, error } = await admin
        .from("scheduled_messages")
        .update({
          status: "failed",
          outcome_reason: "send_timeout",
          finished_at: agora.toISOString(),
        })
        .eq("status", "sending")
        .lt("claimed_at", corte.toISOString())
        .select(COLUMNS_SEM_CORPO);
      if (error) throw new Error(`scheduled_messages: encerrar presas falhou: ${error.message}`);
      return (data ?? []) as unknown as AgendadaVencida[];
    },

    async vencidas(agora, limite) {
      const { data, error } = await admin
        .from("scheduled_messages")
        .select(COLUNAS)
        .eq("status", "pending")
        .lte("scheduled_for", agora.toISOString())
        .order("scheduled_for", { ascending: true })
        .limit(limite);
      if (error) throw new Error(`scheduled_messages: leitura das vencidas falhou: ${error.message}`);
      return (data ?? []) as AgendadaVencida[];
    },

    async reivindicar(id, agora) {
      // O claim É o `update ... where status = 'pending'`: só uma rodada recebe a linha de volta.
      const { data, error } = await admin
        .from("scheduled_messages")
        .update({ status: "sending", claimed_at: agora.toISOString() })
        .eq("id", id)
        .eq("status", "pending")
        .select("id")
        .maybeSingle();
      if (error) throw new Error(`scheduled_messages: claim falhou: ${error.message}`);
      return data !== null;
    },

    async devolver(id) {
      const { error } = await admin
        .from("scheduled_messages")
        .update({ status: "pending", claimed_at: null })
        .eq("id", id)
        .eq("status", "sending");
      if (error) throw new Error(`scheduled_messages: devolver falhou: ${error.message}`);
    },

    async encerrar(id, d, agora) {
      const { data, error } = await admin
        .from("scheduled_messages")
        .update({
          status: d.status,
          outcome_reason: d.motivo,
          message_id: d.messageId,
          finished_at: agora.toISOString(),
        })
        .eq("id", id)
        .eq("status", "sending")
        .select("id")
        .maybeSingle();
      if (error) throw new Error(`scheduled_messages: encerrar falhou: ${error.message}`);
      return data !== null;
    },

    async carregarConversa(organizationId, conversationId): Promise<ConversaDoEnvio | null> {
      const { data, error } = await admin
        .from("conversations")
        .select(
          "assigned_to_user_id, department_id, last_inbound_at, channel_session_id, contacts:contact_id(is_blocked, is_anonymized), channel_sessions:channel_session_id(provider, archived_at)",
        )
        .eq("organization_id", organizationId)
        .eq("id", conversationId)
        .maybeSingle();
      if (error) throw new Error(`conversa: leitura falhou: ${error.message}`);
      if (!data) return null;
      const c = data as unknown as ConversaLida;
      return {
        contactBlocked: c.contacts?.is_blocked === true,
        contactAnonymized: c.contacts?.is_anonymized === true,
        channelSessionId: c.channel_session_id,
        provider: c.channel_sessions?.provider ?? null,
        channelArchived: Boolean(c.channel_sessions?.archived_at),
        lastInboundAt: c.last_inbound_at,
        assignedToUserId: c.assigned_to_user_id,
        departmentId: c.department_id,
      };
    },

    async autorAindaAtende(organizationId, autorId, conversa) {
      // O cliente admin não passa pela RLS: a regra de visibilidade roda aqui, sobre o que foi lido (CA-35).
      const contexto = await carregarContexto(admin, organizationId);
      const ator = (await carregarAtores(admin, organizationId, [autorId], contexto)).get(autorId);
      if (!ator || ator.tipo !== "usuario") return false;
      // agent+ ativo: viewer e quem perdeu o vínculo (papel nulo) não enviam.
      if (ator.papel !== "agent" && ator.papel !== "manager" && ator.papel !== "admin") return false;
      return podeVerConversa(ator, contexto, {
        assignedToUserId: conversa.assignedToUserId,
        departmentId: conversa.departmentId,
      });
    },

    proximaAberturaDoNumero: (organizationId, channelSessionId, agora) =>
      adiarAteAJanelaAbrir(admin, organizationId, channelSessionId, agora),

    async enviar(a) {
      const mensagem = await sendMessageHandler(
        admin,
        {
          organization_id: a.organization_id,
          actor: { type: "user", id: a.author_user_id as string },
          requestId,
          // O id da agendada é o id da mensagem: um segundo disparo da MESMA linha bateria na chave primária.
          internalMessageId: a.id,
        },
        { conversation_id: a.conversation_id, type: "text", body: a.body as string } as Parameters<
          typeof sendMessageHandler
        >[2],
      );
      const m = mensagem as unknown as { id: string | null; status: string };
      return { status: String(m.status), id: m.id ?? null };
    },

    async avisar(a, motivo: MotivoAgendada) {
      try {
        const { error } = await admin.from("agent_inbox_items").insert(
          montaAvisoDeConversa(
            {
              organization_id: a.organization_id,
              kind: "message_send_stuck" as const,
              severity: "warn",
              title: "Uma mensagem agendada não foi enviada",
              body: `${FRASE_DO_MOTIVO[motivo]} Nada foi reenviado automaticamente.`,
              ref_kind: "conversation",
              ref_id: a.conversation_id,
            },
            a.conversation_id,
          ),
        );
        if (error) throw new Error(error.message);
      } catch (erro) {
        // O aviso é o que torna a falha visível; perdê-lo recriaria o defeito. Mas não derruba a rodada.
        logger.error("[scheduled-messages] aviso na Central falhou", {
          scheduled_message_id: a.id,
          organization_id: a.organization_id,
          error: erro instanceof Error ? erro.message : String(erro),
        });
      }
    },

    ehRecusaDeJanela,
  };
}

/** `presas` não precisa do texto — só do que o aviso e o encerramento usam. */
const COLUMNS_SEM_CORPO = "id, organization_id, conversation_id, author_user_id, scheduled_for, created_at";
