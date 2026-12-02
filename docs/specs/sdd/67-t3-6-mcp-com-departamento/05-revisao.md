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

## Aprovação
| Data | Quem | Decisão |
|---|---|---|
| 2026-12-02 | Sciuba | Q-1 a Q-5 aceitas como recomendadas. **A spec e a proposta de schema ainda não estão aprovadas** |
