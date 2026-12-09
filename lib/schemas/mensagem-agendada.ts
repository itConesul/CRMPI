import { z } from "zod";

import { LIMITE_DO_TEXTO } from "@/lib/mensagens-agendadas/vocabulario";

/**
 * Corpo do POST `/api/v1/conversations/[id]/scheduled-messages` (#71, spec B).
 *
 * O limite do texto aqui é só o teto do `check` da coluna; a regra de "vazio depois do trim" e de variável por
 * preencher é de `avaliarAgendamento`, que devolve o motivo específico.
 */
export const mensagemAgendadaSchema = z.object({
  body: z.string().max(LIMITE_DO_TEXTO * 2),
  /** ISO-8601. O fuso vem no próprio texto (`Z` ou `-03:00`); a regra confere que é futuro. */
  scheduled_for: z.string().min(1).max(64),
});
export type MensagemAgendadaInput = z.infer<typeof mensagemAgendadaSchema>;
