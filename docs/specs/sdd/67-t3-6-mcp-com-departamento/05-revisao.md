# 05 — Revisão

## Perguntas ao dono
Respondidas em 2026-12-02: o dono (Sciuba) aceitou as cinco recomendações.

| # | Pergunta | Decisão (recomendação aceita) |
|---|---|---|
| Q-1 | Tokens que **já existem**: ficam restritos ou continuam com a empresa inteira? | **Restritos** (só sem setor) quando o isolamento for ligado. Nada muda na atualização; "empresa inteira" exige recriar o token, o que cumpre a escolha explícita. Custo: integração em uso precisa de token novo antes de ligar |
| Q-2 | F1 diz que `admin` **ou `manager`** escolhe "empresa inteira", mas hoje só `admin` cria token. Abrir a criação ao `manager`? | **Não.** Continua só `admin` |
| Q-3 | Editar o alcance de um token existente? | **Não** nesta tarefa: revogar e criar |
| Q-4 | A regra B vale para token com papel abaixo de `manager`? | **Sim**, como para o `agent` |
| Q-5 | Linha ligada à conversa que não diz qual (caso, follow-up, agendamento ou atividade sem `conversation_id`): o token restrito vê? | Agendamento e follow-up manuais, **sim** (como "sem setor"); atividade conversacional sem origem, **não** (regra do F6: só `manager`+) |

Q-6 e Q-7, abertas pela T0, estão em `06-inventario-t0.md` e foram respondidas em 2026-12-04.

## Review do #209 (cMoreiraSul)
Sugestões aceitas pelo dono em 2026-12-02:

1. O mint do token efêmero informa o alcance de propósito (T1).
2. A tela de API tokens sai do caminho da T4b e vai para depois dela, junto da T6b (T7).
3. Pergunta 5 da #67: atividade conversacional exige a visibilidade do lead **e** da conversa. Confirma a resposta
   de 2026-11-30 (`67-t3-3-atividade-diz-a-conversa/05-revisao.md`, Q-4).

## Ajustes de 2026-12-04 (pedidos pelo dono, antes da aprovação)
1. A proposta de schema passa a trazer a função de criação, o `enable row level security` e os `revoke`/`grant`.
2. O alcance do token deixa de ser escrevível pela sessão: vínculos só de leitura e `department_scope` fora do grant.
3. CA-1 e CA-2 passam a ser provados no job `e2e`; o `test:db` não tem PostgREST.

A proposta de schema postada na #67 em 2026-12-02 é **anterior** a estes ajustes: a nova precisa ser postada lá antes de ser
aprovada.

## Aprovação
| Data | Quem | Decisão |
|---|---|---|
| 2026-12-02 | Sciuba | Q-1 a Q-5 aceitas como recomendadas. A spec e a proposta de schema ainda não estavam aprovadas |
| 2026-12-04 | Sciuba | **Spec e proposta de schema aprovadas**, sobre o schema [postado na #67](https://github.com/itConesul/CRMPI/issues/67#issuecomment-7414899457) |
