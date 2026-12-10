/**
 * O vocabulário da mensagem agendada (#71, spec B). Fonte única: a rota, o disparador e a tela leem daqui.
 *
 * `status` TEM check no banco (`scheduled_messages_status_check`, migration 0267), então vai para o invariante
 * banco×TypeScript. `outcome_reason` NÃO tem check: é vocabulário aberto, e é por isso que o emissor usa estas
 * constantes e nunca string literal.
 */
export const STATUS_AGENDADA = ["pending", "sending", "sent", "failed", "cancelled"] as const;
export type StatusAgendada = (typeof STATUS_AGENDADA)[number];

/** Por que uma agendada não saiu (ou foi cancelada). Texto para a pessoa fica em `FRASE_DO_MOTIVO`. */
export const MOTIVO_AGENDADA = {
  /** Quem agendou cancelou pela conversa. */
  cancelada_por_quem_agendou: "cancelled_by_author",
  /** O contato foi anonimizado (o gatilho do banco grava este). */
  contato_anonimizado: "contact_anonymized",
  contato_bloqueado: "contact_blocked",
  canal_arquivado: "channel_archived",
  janela_fechada: "outside_messaging_window",
  autor_sem_acesso: "author_lost_access",
  cliente_respondeu: "customer_replied",
  envio_sem_confirmacao: "send_timeout",
  envio_nao_saiu: "send_not_delivered",
  envio_recusado: "send_refused",
  leitura_indisponivel: "read_unavailable",
  conversa_sumiu: "conversation_missing",
} as const;
export type MotivoAgendada = (typeof MOTIVO_AGENDADA)[keyof typeof MOTIVO_AGENDADA];

/** A frase que vai ao aviso da Central — diz a conversa, o motivo e que NADA foi reenviado. */
export const FRASE_DO_MOTIVO: Record<MotivoAgendada, string> = {
  cancelled_by_author: "A mensagem agendada foi cancelada.",
  contact_anonymized: "O contato foi anonimizado, então a mensagem agendada foi cancelada.",
  contact_blocked: "O contato pediu para não receber mensagens.",
  channel_archived: "O canal foi arquivado.",
  outside_messaging_window: "A janela de 24h fechou: só um modelo aprovado sai daqui.",
  author_lost_access: "Quem agendou não atende mais esta conversa.",
  customer_replied: "O cliente respondeu antes do horário, então a mensagem agendada não foi enviada.",
  send_timeout: "O envio não foi confirmado a tempo e não será repetido.",
  send_not_delivered: "O canal não confirmou o envio.",
  send_refused: "O envio foi recusado.",
  read_unavailable: "Não foi possível conferir a conversa no horário.",
  conversation_missing: "A conversa não existe mais.",
};

/** Teto do texto — o mesmo do `check` da coluna `body`. */
export const LIMITE_DO_TEXTO = 4096;

/** Uma agendada `sending` há mais que isto virou envio sem desfecho: falha com aviso, sem reenviar (RF-16). */
export const ENVIO_PRESO_APOS_MS = 5 * 60 * 1000;

/**
 * Quanto o disparador insiste quando NÃO consegue ler a conversa ou a visibilidade do autor (RF-14, review do #270).
 * Passado isto desde o horário marcado, a linha falha com aviso em vez de voltar a `pending` para sempre.
 */
export const TOLERANCIA_DE_LEITURA_MS = 30 * 60 * 1000;
