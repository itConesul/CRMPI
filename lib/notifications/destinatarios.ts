/**
 * Quem recebe o push (spec #120).
 *
 * Nenhuma função de envio aceita "só a organização": o envio recebe a LISTA já decidida, e quem decide é este módulo.
 * Foi a existência de um envio à organização inteira que tornou fácil mandar o texto de uma mensagem a quem não podia
 * lê-la, e a quem já nem era da equipe.
 *
 * Fase A (este arquivo): membro ATIVO (`revoked_at is null`) e, na menção, papel `agent` ou acima. A Fase B acrescenta
 * a visibilidade da conversa, sobre `lib/visibilidade/`.
 *
 * **Falha fechada.** Se algo não puder ser lido, ninguém recebe, e o motivo vai para o log com ids e contagens, nunca com
 * o texto da mensagem ou da nota. Avisar de menos é recuperável; avisar a quem não devia, não.
 *
 * O estado é lido NA HORA DO ENVIO: o evento pode ter nascido antes de a pessoa ser revogada.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { roleAtLeast, type Role } from "@/lib/auth/types";
import { logger } from "@/lib/logger";

import type { Assinante } from "./web_push";

type Db = Pick<SupabaseClient, "from">;

class Indisponivel extends Error {
  constructor(readonly motivo: string) {
    super(motivo);
  }
}

interface LinhaDeAssinatura {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/**
 * Os assinantes da organização que ainda são membros, com o papel de cada um. **Lança** `Indisponivel` se não consegue ler:
 * quem chama é que decide fechar.
 */
export async function assinantesAtivos(
  db: Db,
  organizationId: string,
): Promise<Array<{ assinante: Assinante; papel: Role }>> {
  const { data: subs, error: subsErr } = await db
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh, auth")
    .eq("organization_id", organizationId);
  if (subsErr) throw new Indisponivel("assinantes_ilegiveis");
  const linhas = (subs ?? []) as LinhaDeAssinatura[];
  if (linhas.length === 0) return [];

  const userIds = [...new Set(linhas.map((l) => l.user_id))];
  const { data: membros, error: membrosErr } = await db
    .from("user_organizations")
    .select("user_id, role")
    .eq("organization_id", organizationId)
    .is("revoked_at", null)
    .in("user_id", userIds);
  if (membrosErr) throw new Indisponivel("membros_ilegiveis");

  const papelDe = new Map(((membros ?? []) as Array<{ user_id: string; role: Role }>).map((m) => [m.user_id, m.role]));
  return linhas.flatMap((l) => {
    const papel = papelDe.get(l.user_id);
    if (!papel) return []; // revogado, ou nem é membro desta organização
    return [{ assinante: { id: l.id, userId: l.user_id, endpoint: l.endpoint, p256dh: l.p256dh, auth: l.auth }, papel }];
  });
}

/**
 * Quem recebe o push de uma mensagem recebida. Fase A: os assinantes de membro ativo.
 *
 * `conversationId` entra no contrato desde já: a Fase B o usa para decidir quem vê a conversa. O `viewer` recebe, porque
 * a regra de visibilidade de hoje o deixa ver toda conversa (RF-6: esta spec não inventa regra de produto).
 */
export async function destinatariosDeMensagem(
  db: Db,
  i: { organizationId: string; conversationId: string },
): Promise<Assinante[]> {
  try {
    const ativos = await assinantesAtivos(db, i.organizationId);
    logger.info("push_destinatarios", { evento: "message.received", organizationId: i.organizationId, ativos: ativos.length });
    return ativos.map((a) => a.assinante);
  } catch (err) {
    return fechar(i.organizationId, err);
  }
}

/**
 * O destinatário da menção lê notas e é membro ativo: `viewer` não lê nem escreve nota, então o trecho dela não pode sair
 * por push. Sem a conversa citada não há como conferir quem a vê, e a caixa de entrada não é um destino: fecha (Q-4).
 */
export async function podeReceberMencao(
  db: Db,
  i: { organizationId: string; conversationId: string | null; toUserId: string },
): Promise<boolean> {
  if (!i.conversationId) return false;
  const { data, error } = await db
    .from("user_organizations")
    .select("role")
    .eq("organization_id", i.organizationId)
    .eq("user_id", i.toUserId)
    .is("revoked_at", null)
    .maybeSingle();
  if (error) {
    fechar(i.organizationId, new Indisponivel("membros_ilegiveis"));
    return false;
  }
  return roleAtLeast((data as { role?: string } | null)?.role, "agent");
}

function fechar(organizationId: string, err: unknown): never[] {
  const motivo = err instanceof Indisponivel ? err.motivo : "erro_inesperado";
  logger.warn("push_destinatarios_indisponiveis", { organizationId, motivo });
  return [];
}
