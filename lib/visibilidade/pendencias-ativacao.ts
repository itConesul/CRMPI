/**
 * AS PENDÊNCIAS DE SEGURANÇA QUE BLOQUEIAM LIGAR O ACESSO POR UNIDADE (spec 263, #276).
 *
 * Fonte ÚNICA. O `PATCH /api/v1/settings/unit-access` recusa ligar enquanto esta lista tiver itens (409
 * `unit_access_blocked_by_pending_security`), o `GET` a devolve e o assistente a mostra. A lista espelha, SEM acrescentar nem
 * omitir, o bloco "O interruptor `unit_access` NÃO pode ser ligado em produção até estas pendências fecharem" de
 * `docs/specs/sdd/263-unidades-departamentos-funis/04-tarefas.md` (itens de SEGURANÇA). As de acabamento não bloqueiam e ficam fora.
 *
 * ⚠️ FECHAR UMA PENDÊNCIA = TIRÁ-LA DESTA CONSTANTE, no mesmo PR que a fecha, e riscá-la no `04-tarefas.md`. Quando a lista
 * ficar vazia, a trava se desfaz sozinha. Não existe outra chave: deixar um item aqui por esquecimento mantém a ativação travada
 * (falha para o lado seguro), e apagá-lo antes da hora é exatamente o que o PR que o apaga precisa provar.
 *
 * Fora da lista, de propósito: o item 5 do documento (correções de RLS: gerente cria funil, atendente cadastra contato, gerente
 * edita funis) — o próprio `04-tarefas.md` o marca como feito no #272 e no #274.
 */

export interface PendenciaDeAtivacao {
  /** Identificador estável: vai em `details.pending` da resposta e é o que a tela e os testes citam. */
  id: string;
  /** Texto para a pessoa (pt-BR; quem exibe passa por `t()`/`traduzir()`). */
  descricao: string;
  /** Onde a pendência está descrita no `04-tarefas.md` (item da seção de segurança). */
  item: number;
}

export const PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO: readonly PendenciaDeAtivacao[] = [
  {
    id: "token_e_mcp_sem_funil",
    item: 1,
    descricao: "Token de API e MCP ainda não conhecem o funil, e a busca de contato por token não aplica a regra.",
  },
  {
    id: "varredura_de_card_funil_e_etapa",
    item: 2,
    descricao: "Os 61 pontos da varredura de card, funil e etapa ainda não foram classificados um a um, e há relatórios e conversões com client administrativo.",
  },
  {
    id: "tabelas_filhas_de_contato",
    item: 3,
    descricao: "Tabelas filhas de contato além de pedidos e capturas de webhook (feitos no P1b; solicitações de LGPD já são só do administrador) ainda têm política só por organização.",
  },
  {
    id: "sobrecarga_antiga_de_fn_can_view_lead",
    item: 4,
    descricao: "A sobrecarga antiga de 2 argumentos de fn_can_view_lead ainda existe e deixa um caminho sem funil.",
  },
  {
    id: "contato_do_participante_do_negocio",
    item: 9,
    descricao: "O contato de um participante do negócio ainda não fica visível a quem vê o negócio (D-3): a lista mostra o participante e abrir o contato dá 404.",
  },
];

/** Ids das pendências abertas. Recebe a lista por parâmetro para o teste provar os dois lados sem mexer na constante. */
export function pendenciasAbertas(
  lista: readonly PendenciaDeAtivacao[] = PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO,
): string[] {
  return lista.map((p) => p.id);
}

/** Pura: a ativação só está liberada com a lista vazia. */
export function ativacaoLiberada(
  lista: readonly PendenciaDeAtivacao[] = PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO,
): boolean {
  return lista.length === 0;
}
