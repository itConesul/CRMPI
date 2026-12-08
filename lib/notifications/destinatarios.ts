/**
 * Quem recebe o push (spec #120).
 *
 * Nenhuma função de envio aceita "só a organização": o envio recebe a LISTA já decidida, e quem decide é este módulo.
 * Foi a existência de um envio à organização inteira que tornou fácil mandar o texto de uma mensagem a quem não podia
 * lê-la, e a quem já nem era da equipe.
 *
 * **Quem recebe é quem PODE VER a conversa**, pela decisão compartilhada de `lib/visibilidade/` (T3.4), a mesma de
 * `fn_can_view_conversation`. Este módulo NÃO inventa regra de produto (RF-6): se a regra deixa o `viewer` ver, o
 * `viewer` recebe. O membro revogado, ou que nem é membro, volta de `carregarAtores` com papel nulo e a regra o nega.
 *
 * **Falha fechada.** Se algo não puder ser lido, ninguém recebe, e o motivo vai para o log com ids e contagens, nunca com
 * o texto da mensagem ou da nota. Avisar de menos é recuperável; avisar a quem não devia, não.
 *
 * O estado é lido NA HORA DO ENVIO: o evento pode ter nascido antes de a conversa mudar de dono ou de setor, ou de a
 * pessoa ser revogada.
 *
 * Custo por evento (RNF-1): uma leitura das inscrições, uma da conversa, uma do contexto e uma em lote dos atores. Nenhuma
 * por assinante.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { roleAtLeast } from "@/lib/auth/types";
import { logger } from "@/lib/logger";
import { carregarAtores, carregarContexto } from "@/lib/visibilidade/carregar";
import { podeVerConversa } from "@/lib/visibilidade/regra";

import type { Assinante } from "./web_push";

type Db = SupabaseClient;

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

async function listarAssinaturas(db: Db, organizationId: string): Promise<LinhaDeAssinatura[]> {
  const { data, error } = await db
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh, auth")
    .eq("organization_id", organizationId);
  if (error) throw new Indisponivel("assinantes_ilegiveis");
  return (data ?? []) as LinhaDeAssinatura[];
}

/** As leituras de `lib/visibilidade/` lançam em erro; aqui viram um motivo que não repete a mensagem do banco. */
async function deVisibilidade<T>(leitura: Promise<T>): Promise<T> {
  try {
    return await leitura;
  } catch {
    throw new Indisponivel("visibilidade_ilegivel");
  }
}

/**
 * Quem recebe o push de uma mensagem recebida: os assinantes de membro ATIVO que podem ver a conversa.
 * O `viewer` recebe quando a regra o deixa ver (RF-6).
 */
export async function destinatariosDeMensagem(
  db: Db,
  i: { organizationId: string; conversationId: string },
): Promise<Assinante[]> {
  try {
    const linhas = await listarAssinaturas(db, i.organizationId);
    if (linhas.length === 0) return [];

    // A conversa, com a ORGANIZAÇÃO no filtro. Inexistente (ou de outra organização) tem motivo próprio e NUNCA vira "sem
    // restrição". É lida AQUI, e não numa função à parte, porque a varredura de visibilidade só aceita a leitura de
    // conversa cujo resultado é conferido por `podeVerConversa` na mesma função.
    const { data: conversa, error: conversaErr } = await db
      .from("conversations")
      .select("assigned_to_user_id, department_id")
      .eq("organization_id", i.organizationId)
      .eq("id", i.conversationId)
      .maybeSingle();
    if (conversaErr) throw new Indisponivel("conversa_ilegivel");
    if (!conversa) throw new Indisponivel("conversa_inexistente");

    const userIds = [...new Set(linhas.map((l) => l.user_id))];
    // O contexto primeiro: `carregarAtores` precisa dele para saber se carrega o alcance por unidade (spec 263).
    const contexto = await deVisibilidade(carregarContexto(db, i.organizationId));
    const atores = await deVisibilidade(carregarAtores(db, i.organizationId, userIds, contexto));

    // `sistema` não existe aqui: `carregarAtores` só devolve usuários, e papel nulo é quem não é membro ativo.
    const ativos = linhas.filter((l) => {
      const ator = atores.get(l.user_id);
      return ator?.tipo === "usuario" && ator.papel !== null;
    });
    const visiveis = ativos.filter((l) => {
      const ator = atores.get(l.user_id);
      return (
        ator !== undefined &&
        podeVerConversa(ator, contexto, {
          assignedToUserId: conversa.assigned_to_user_id,
          departmentId: conversa.department_id,
        })
      );
    });
    logger.info("push_destinatarios", {
      evento: "message.received",
      organizationId: i.organizationId,
      assinantes: linhas.length,
      ativos: ativos.length,
      visiveis: visiveis.length,
    });
    return visiveis.map((l) => ({ id: l.id, userId: l.user_id, endpoint: l.endpoint, p256dh: l.p256dh, auth: l.auth }));
  } catch (err) {
    return fechar(i.organizationId, err);
  }
}

/**
 * O destinatário da menção é membro ativo, lê notas (`agent` ou acima) E vê a conversa citada: `viewer` não lê nem
 * escreve nota, e quem não vê a conversa não pode receber o trecho dela. Sem a conversa citada não há como conferir, e
 * a caixa de entrada não é um destino: fecha (Q-4).
 */
export async function podeReceberMencao(
  db: Db,
  i: { organizationId: string; conversationId: string | null; toUserId: string },
): Promise<boolean> {
  if (!i.conversationId) return false;
  try {
    const { data: conversa, error: conversaErr } = await db
      .from("conversations")
      .select("assigned_to_user_id, department_id")
      .eq("organization_id", i.organizationId)
      .eq("id", i.conversationId)
      .maybeSingle();
    if (conversaErr) throw new Indisponivel("conversa_ilegivel");
    if (!conversa) throw new Indisponivel("conversa_inexistente");

    const contexto = await deVisibilidade(carregarContexto(db, i.organizationId));
    const atores = await deVisibilidade(carregarAtores(db, i.organizationId, [i.toUserId], contexto));
    const ator = atores.get(i.toUserId);
    if (!ator || ator.tipo !== "usuario" || !roleAtLeast(ator.papel, "agent")) return false;
    return podeVerConversa(ator, contexto, {
      assignedToUserId: conversa.assigned_to_user_id,
      departmentId: conversa.department_id,
    });
  } catch (err) {
    fechar(i.organizationId, err);
    return false;
  }
}

function fechar(organizationId: string, err: unknown): never[] {
  const motivo = err instanceof Indisponivel ? err.motivo : "erro_inesperado";
  logger.warn("push_destinatarios_indisponiveis", { organizationId, motivo });
  return [];
}
