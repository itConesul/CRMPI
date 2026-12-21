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

// Vazia desde a migration 0285 (2026-12-21): a última, `conversa_sem_departamento` (D-4, item 10), fechou com a conversa sem unidade
// só do admin e a trava de ESTRUTURA no assistente (`lib/visibilidade/estrutura-ativacao.ts`). A anterior, `tabelas_filhas_de_contato`
// (item 3), fechou na 0284. Ligar ainda exige o isolamento por departamento, a estrutura completa e a confirmação de quem administra.
export const PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO: readonly PendenciaDeAtivacao[] = [];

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
