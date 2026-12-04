/**
 * Como as ferramentas do MCP aplicam o ALCANCE do token (PRD-01 / #67, T3.6, T3).
 *
 * O ator já está no contexto (`McpContext.visibilidade`, T2): `token` no HTTP, `sistema` no runtime nativo. Aqui ele vira
 * duas coisas que a ferramenta usa, e só estas duas — para nenhuma ferramenta reimplementar a regra:
 *  - `alcanca(linha)`: decide sobre UMA conversa já lida (guarda por id, ANTES de qualquer efeito);
 *  - `filtroDeConversas()`: o filtro PostgREST para LISTAR, aplicado na consulta, nunca depois da página
 *    (filtrar depois do `select` deixa a página curta e vaza a contagem).
 *
 * **Falha fechada** (RF-8): se o contexto da organização não puder ser lido, a chamada é recusada. A leitura só acontece
 * quando ela pode mudar a resposta: o runtime nativo (`sistema`) e o token de empresa inteira veem tudo e nem consultam o
 * banco, então o caminho de quem já funcionava hoje não ganha uma query nem um ponto de falha novo (RF-6, RF-7, CA-6).
 *
 * Conversa fora do alcance responde como INEXISTENTE (RF-5): quem usa `alcanca` lança o mesmo erro de "não encontrada" que
 * a ferramenta já lançava, para o token não descobrir pelo texto do erro que a conversa existe em outro setor.
 */
import { ApiError } from "@/lib/api/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { carregarContexto } from "@/lib/visibilidade/carregar";
import { filtroPostgrest, type AlvoDeColunas } from "@/lib/visibilidade/filtros";
import {
  podeVerConversa,
  regraEfetiva,
  type ContextoDaOrganizacao,
  type RegraEfetiva,
} from "@/lib/visibilidade/regra";

import type { McpContext } from "./types";

/** As colunas de `conversations` que a regra lê. */
export interface ConversaDoAlcance {
  assigned_to_user_id: string | null;
  department_id: string | null;
}

/** Colunas a acrescentar ao `select` de uma ferramenta que já lê a conversa. */
export const COLUNAS_DO_ALCANCE = "assigned_to_user_id, department_id";

const ALVO_CONVERSAS: AlvoDeColunas = { assigned: "assigned_to_user_id", department: "department_id" };

export interface VisaoDoMcp {
  /** A regra normalizada (`tudo` quando nada restringe). */
  regra: RegraEfetiva;
  /** O contexto da organização com que a regra foi decidida (`setorLigado` e modo). */
  organizacao: ContextoDaOrganizacao;
  /** Este ator enxerga esta conversa? */
  alcanca(conversa: ConversaDoAlcance): boolean;
  /** Filtro para `.or(...)` numa consulta de `conversations`; `null` = sem filtro. Nunca vira "sem filtro" por engano. */
  filtroDeConversas(): string | null;
}

/** Sem leitura: usado quando a regra independe da organização (`sistema` e token de empresa inteira). */
const SEM_CONTEXTO: ContextoDaOrganizacao = { modo: "all", setorLigado: false };

function independeDaOrganizacao(ctx: McpContext): boolean {
  const ator = ctx.visibilidade;
  return ator.tipo === "sistema" || (ator.tipo === "token" && ator.alcance === "organizacao");
}

export async function carregarVisao(ctx: McpContext): Promise<VisaoDoMcp> {
  const organizacao = independeDaOrganizacao(ctx)
    ? SEM_CONTEXTO
    : await carregarContexto(ctx.supabase, ctx.organizationId);
  const regra = regraEfetiva(ctx.visibilidade, organizacao, "conversa");
  return {
    regra,
    organizacao,
    alcanca: (c) =>
      podeVerConversa(ctx.visibilidade, organizacao, {
        assignedToUserId: c.assigned_to_user_id,
        departmentId: c.department_id,
      }),
    filtroDeConversas: () => filtroPostgrest(regra, ALVO_CONVERSAS),
  };
}

/**
 * Lê a conversa pelo id, SÓ da organização do contexto, e devolve `null` se ela não existe **ou** está fora do alcance:
 * os dois casos são o mesmo para quem pergunta. Para a ferramenta que não lê a conversa por outro motivo.
 */
export async function conversaNoAlcance(
  ctx: McpContext,
  conversationId: string,
): Promise<ConversaDoAlcance | null> {
  const visao = await carregarVisao(ctx);
  const { data, error } = await ctx.supabase
    .from("conversations")
    .select(`id, ${COLUNAS_DO_ALCANCE}`)
    .eq("organization_id", ctx.organizationId)
    .eq("id", conversationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const linha = data as ConversaDoAlcance;
  // O predicado é chamado AQUI, sobre o que a leitura devolveu: é o que a varredura de visibilidade reconhece como conferência.
  const visivel = podeVerConversa(ctx.visibilidade, visao.organizacao, {
    assignedToUserId: (data as ConversaDoAlcance).assigned_to_user_id,
    departmentId: (data as ConversaDoAlcance).department_id,
  });
  return visivel ? linha : null;
}

/** O MESMO erro que os handlers dão à conversa que não existe: fora do alcance é inexistente (RF-5). */
export const conversaNaoEncontrada = (requestId: string): ApiError =>
  new ApiError(404, "not_found", undefined, requestId, traduzir("Conversa não encontrada.", "pt-BR"));

/**
 * A guarda por id: lança `erroDeInexistente()` se a conversa não existe **ou** está fora do alcance, e roda ANTES de qualquer
 * efeito da ferramenta. Quando nada restringe (`sistema`, empresa inteira, isolamento desligado) não faz leitura nenhuma: a
 * ferramenta segue como hoje, inclusive para a conversa que não existe, que ela já tratava do jeito dela.
 */
export async function garantirConversaNoAlcance(
  ctx: McpContext,
  conversationId: string,
  erroDeInexistente: () => Error,
): Promise<void> {
  const visao = await carregarVisao(ctx);
  if (visao.regra.tipo === "tudo") return;
  const { data, error } = await ctx.supabase
    .from("conversations")
    .select(`id, ${COLUNAS_DO_ALCANCE}`)
    .eq("organization_id", ctx.organizationId)
    .eq("id", conversationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw erroDeInexistente();
  // O predicado é chamado AQUI, sobre o que a leitura devolveu (ver conversaNoAlcance).
  const visivel = podeVerConversa(ctx.visibilidade, visao.organizacao, {
    assignedToUserId: (data as ConversaDoAlcance).assigned_to_user_id,
    departmentId: (data as ConversaDoAlcance).department_id,
  });
  if (!visivel) throw erroDeInexistente();
}

/** A conversa embutida pelo PostgREST: objeto (muitos-para-um), ou lista de um quando o tipo é inferido sem schema. */
function conversaEmbutida(linha: { conversations?: unknown }): ConversaDoAlcance | null {
  const c = Array.isArray(linha.conversations) ? linha.conversations[0] : linha.conversations;
  return (c ?? null) as ConversaDoAlcance | null;
}

export interface OpcoesDaGuardaPorLinha {
  /** Tabela cuja linha aponta para a conversa por `conversation_id` e tem `organization_id`. */
  tabela: string;
  id: string;
  /**
   * Linha SEM conversa (Q-5 da T3.6): `visivel` = vale como "sem setor" (agendamento e follow-up criados à mão);
   * `oculta` = só manager+ (o token não é). Linha cuja conversa não existe mais também NÃO é visível.
   */
  semConversa: "visivel" | "oculta";
  erroDeInexistente: () => Error;
}

/**
 * A guarda por LINHA ligada a uma conversa (caso, agendamento, follow-up…): a visibilidade é a da conversa da linha. Lança
 * `erroDeInexistente()` se a linha não existe, é de outra organização ou a conversa dela está fora do alcance, ANTES de
 * qualquer efeito. Sem restrição (`sistema`, empresa inteira, isolamento desligado) não lê nada.
 */
export async function garantirLinhaNoAlcance(ctx: McpContext, o: OpcoesDaGuardaPorLinha): Promise<void> {
  const visao = await carregarVisao(ctx);
  if (visao.regra.tipo === "tudo") return;
  const { data, error } = await ctx.supabase
    .from(o.tabela)
    .select("id, conversation_id, conversations:conversation_id(assigned_to_user_id, department_id)")
    .eq("organization_id", ctx.organizationId)
    .eq("id", o.id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw o.erroDeInexistente();
  if (data.conversation_id === null || data.conversation_id === undefined) {
    if (o.semConversa === "oculta") throw o.erroDeInexistente();
    return;
  }
  // A conversa da linha sumiu: não há o que conferir, e "não sei" nunca vira "pode ver".
  if (!conversaEmbutida(data)) throw o.erroDeInexistente();
  // O predicado é chamado AQUI, sobre o que a leitura devolveu (ver conversaNoAlcance).
  const visivel = podeVerConversa(ctx.visibilidade, visao.organizacao, {
    assignedToUserId: conversaEmbutida(data)!.assigned_to_user_id,
    departmentId: conversaEmbutida(data)!.department_id,
  });
  if (!visivel) throw o.erroDeInexistente();
}
