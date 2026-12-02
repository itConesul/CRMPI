/**
 * O vocabulário dos avisos da Central que falam de UMA conversa, e o gate de quem os emite (T3.3b da #67; spec
 * `docs/specs/sdd/67-t3-3b-aviso-diz-a-conversa/`).
 *
 * `agent_inbox_items.conversation_id` (migration 0250) diz de qual conversa o aviso veio. Ninguém a LÊ ainda: a regra que
 * decide quem vê o aviso é a RLS da T4b. Aqui só se garante que quem emite um aviso de conversa a informa.
 *
 * Duas famílias de kind, e o que as separa NÃO é o `kind` sozinho:
 *  - **Sempre de conversa** (`AVISOS_DE_CONVERSA`): o tipo exige `conversationId`; sem ele o emissor não compila.
 *  - **Mistos** (`AVISOS_MISTOS`): o MESMO kind tem emissor que sabe a conversa e emissor que não sabe. `handoff` é aberto
 *    por contato (dedupe por contato) e `job_dead` aponta, nos emissores de infraestrutura, para um job ou um cron, e numa exceção (resposta a caso obsoleto) para uma conversa. Ficam fora do gate de
 *    compilação e são protegidos por teste e pela varredura (`tests/unit/avisos-de-conversa-emissores.test.ts`).
 *    **A T4b não pode decidir só pelo `kind`.**
 *
 * `message_send_stuck` pode chegar sem conversa (a mensagem não a tinha): o tipo exige a decisão EXPLÍCITA (`string | null`),
 * e o `null` grava a linha e avisa em log. Perder o aviso para reclamar da conversa ausente seria o pior dos dois erros.
 */
import type { InboxKind } from "@/lib/agent-engine/db/repository";
import { logger } from "@/lib/logger";

export const AVISOS_DE_CONVERSA = [
  "routing_unassigned",
  "capabilities_missing",
  "message_send_stuck",
  "snooze_expired",
  "promise_unfulfilled",
] as const satisfies readonly InboxKind[];

export type AvisoDeConversa = (typeof AVISOS_DE_CONVERSA)[number];

/** Kinds que misturam emissor com e sem conversa, cada um com o motivo. Fora do gate de compilação. */
export const AVISOS_MISTOS = {
  handoff:
    "o motor abre por contato (ref_kind='contact', dedupe por contato) mas a conversa está no escopo; o de urgência já usa ref_kind='conversation'",
  job_dead:
    "os emissores de infraestrutura apontam o job (job_queue) ou o cron (cron_jobs), que não têm conversa; só o aviso de resposta a caso obsoleto (lib/atendimento/aviso-caso-obsoleto.ts) aponta uma conversa",
} as const satisfies Partial<Record<InboxKind, string>>;

export function ehAvisoDeConversa(kind: string): kind is AvisoDeConversa {
  return (AVISOS_DE_CONVERSA as readonly string[]).includes(kind);
}

/** Aviso de um kind de conversa que chegou SEM a conversa: grava mesmo assim, e deixa rastro. */
export function avisaAvisoSemConversa(kind: string, organizationId: string | null): void {
  logger.warn("inbox.aviso_sem_conversa", { kind, organization_id: organizationId });
}

/**
 * A linha de `agent_inbox_items` com a conversa, para os emissores que inserem pelo cliente do supabase-js (o `insertInboxItem`
 * cobre os que usam `pg`). `conversationId` é OBRIGATÓRIO e explícito (`string | null`): quem não tem conversa diz `null` em vez
 * de esquecer. Para um kind de `AVISOS_DE_CONVERSA` o `null` avisa em log; a linha é gravada de qualquer jeito.
 */
export function montaAvisoDeConversa<T extends { organization_id: string | null; kind: InboxKind }>(
  linha: T,
  conversationId: string | null,
): T & { conversation_id: string | null } {
  if (conversationId === null && ehAvisoDeConversa(linha.kind)) {
    avisaAvisoSemConversa(linha.kind, linha.organization_id);
  }
  return { ...linha, conversation_id: conversationId };
}
