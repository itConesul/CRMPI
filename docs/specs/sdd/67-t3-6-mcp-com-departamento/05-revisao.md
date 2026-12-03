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

## Review do #209 (cMoreiraSul)
Sugestões aceitas pelo dono em 2026-12-02:

1. O mint do token efêmero informa o alcance de propósito (T1).
2. A tela de API tokens sai do caminho da T4b e vai para depois dela, junto da T6b (T7).
3. Pergunta 5 da #67: atividade conversacional exige a visibilidade do lead **e** da conversa. Confirma a resposta
   de 2026-11-30 (`67-t3-3-atividade-diz-a-conversa/05-revisao.md`, Q-4).

## Aprovação
| Data | Quem | Decisão |
|---|---|---|
| 2026-12-02 | Sciuba | Q-1 a Q-5 aceitas como recomendadas. **A spec e a proposta de schema ainda não estão aprovadas** |
