/** Estados de uma mensagem agendada; espelha `scheduled_messages_status_check` (migration 0267, #71). */
export type ScheduledMessageStatus = "pending" | "sending" | "sent" | "failed" | "cancelled";
