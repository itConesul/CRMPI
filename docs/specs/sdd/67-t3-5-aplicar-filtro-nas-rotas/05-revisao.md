# 05 — Revisão e aprovação

## Perguntas (cada uma com a recomendação da spec; **Q-1 a Q-5 decididas em 2026-12-02**, ver "Decisões")

A Q-1 da primeira versão ("especificar agora?") **caiu**: os pré-requisitos foram cumpridos e a spec foi reescrita sobre a `develop` de hoje.

| # | Pergunta | Recomendação desta spec | Por que importa |
|---|---|---|---|
| **Q-1** | Rota **só de `manager`+** ou que **já prova pela sessão** entra na T3.5 como **classificação** (sai da lista, sem filtro novo)? **Isso cria uma categoria permanente na varredura da T3.4**, que hoje só tem dívida com teto (T1 necessária, não condicional, medido na T0) | **Sim**, com motivo, teste da propriedade e teste que fixa as chamadas admin do arquivo (grupos A e B) | Sem isso o teto da varredura nunca chega a zero, e aplicar a função ali seria segunda defesa sobre a RLS ou o papel. **Muda uma regra da T3.4** ("só encolhe"): decisão do dono |
| **Q-2** | **`ai/inbox` (GET)** entra agora ou espera a T4b? A regra de quem vê o aviso, sobretudo o **sem conversa**, ainda não é policy | **Espera a T4b.** O filtro do servidor espelha o banco; adiantar a regra cria duas fontes da verdade. Fica na lista com destino T4b | Decide se a T3.5 tem 1 ou 2 rotas a migrar |
| **Q-3** | **Um PR ou vários?** | **Dois:** grupo D (muda resultado) e classificações A e B (não muda) | Reverter um sem o outro |
| **Q-4** | As três escritas de `agent` com admin (grupo C: `ai/inbox/[id]`, `resolve-all`, `demandas/[id]`), em especial **`ai/inbox/resolve-all`**, ficam abertas até a T4b? | **Sim, declarado.** É a razão de a T4b só ligar depois da T3.5, e o fragmento diz | O dono precisa saber que, com o setor ligado, `resolve-all` de um `agent` ainda alcançaria avisos de outros setores até a T4b |
| **Q-5** | Fragmento de `.changes/`: **`nada_mudou`** ou **`capacidade_nova`**? | **`capacidade_nova`**, descrevendo que o `agent` em `own` passa a ver menos em `ai/cases/[id]/reply`. A Q-4 da T3.4 já registrou o efeito como pretendido | O operador precisa saber que o `agent` passa a ver menos |

## Decisões
| Data | Pergunta | Decisão | Efeito no design | Confirmado por |
|---|---|---|---|---|
| 2026-12-02 | Q-1 | **Aceita pelo dono.** Rota só de `manager`+/`admin` ou que já prova pela sessão entra como classificação, com motivo, teste da propriedade e teste que fixa as chamadas admin do arquivo | Categoria nova e permanente na varredura da T3.4 (T1 necessária); grupos A e B saem da lista `pessoa` sem filtro novo | Sciuba (dono), em 2026-12-02, no review do #206 (também aceita por cMoreiraSul) |
| 2026-12-02 | Q-2 | **`ai/inbox` (GET) espera a T4b.** Fica na lista com destino T4b | A T3.5 migra **1** rota (`ai/cases/[id]/reply`); T4 vira "não se aplica" | cMoreiraSul (recomendação da spec aceita); **ainda sem confirmação do dono**, o review do #206 só decidiu Q-1 e Q-4 |
| 2026-12-02 | Q-3 | **Dois PRs:** grupo D (muda resultado) e classificações A e B (não muda) | Ordem de `04-tarefas.md`: PR 1 = T2/T3 (+T6 e T7 do que migra); PR 2 = T1/T5 | cMoreiraSul (recomendação da spec aceita); **ainda sem confirmação do dono**, o review do #206 só decidiu Q-1 e Q-4 |
| 2026-12-02 | Q-4 | **Sim.** As escritas de `agent` com admin (`ai/inbox/[id]`, `resolve-all`, `demandas/[id]`) ficam abertas até a T4b, declarado no fragmento | R-4 mantido; fragmento diz que `resolve-all` de um `agent` ainda alcança avisos de outros setores até a T4b | Sciuba (dono), em 2026-12-02, no review do #206 (também aceita por cMoreiraSul) |
| 2026-12-02 | Q-5 | **`capacidade_nova`**, dizendo que o `agent` em `own` passa a ver menos em `ai/cases/[id]/reply` | Texto do fragmento da T7 | cMoreiraSul (recomendação da spec aceita); **ainda sem confirmação do dono**, o review do #206 só decidiu Q-1 e Q-4 |

## Comentários de review
| Data | Quem | Ponto | Como foi atendido |
|---|---|---|---|
| 2026-12-02 | Sciuba | A T4b precisa mudar código, não só policy: `ai/inbox` (GET), `ai/inbox/[id]`, `ai/inbox/resolve-all` e `demandas/[id]` usam o client **admin**, que ignora a RLS | Registrado em `02-design.md` (grupos C e D, R-4), em `04-tarefas.md` ("Fora das tarefas") e na linha da T4b de `67-expediente-e-setor/04-tarefas.md`: a T4b inclui a mudança de código dessas 4 rotas |

## Medições de pré-implementação
- **T0 (feita em 2026-12-02, sobre `f38dc38` + a `develop` de hoje):** `analisar()` de `tests/unit/visibilidade-varredura.analisador.ts`
  sobre os 14 arquivos `pessoa` de `visibilidade-varredura.excecoes.ts`, por um teste descartável (não commitado). Achados por arquivo:

  | Arquivo (`app/api/v1/…`) | Achados |
  |---|---|
  | `agenda/agendamentos/[id]` | L44 admin `followup_enrollments` |
  | `ai/agents/[id]/versions/[vid]/test` | L84 admin `ai_agent_runs` (insert com `select`) |
  | `ai/budget` | L324 admin `agent_inbox_items` (update com `select`, `retratarAvisos`, PATCH) |
  | `ai/cases/[id]/reply` | L111 pg `agent_cases` e `conversations` |
  | `ai/evolution` | L115 `indeterminado-tabela` (tabela em variável) |
  | `ai/inbox/[id]` | L54 admin `agent_inbox_items` (update com `select`) |
  | `ai/inbox/resolve-all` | L61 admin `agent_inbox_items` (update com `select`) |
  | `ai/inbox` (GET) | L44 e L58 admin `agent_inbox_items` (a lista e o `open_count`) |
  | `ai/operator-metrics` | L60 admin `event_log` |
  | `ai/usage` | L152 admin `event_log` |
  | `automation-rules/runs/[runId]/resend` | L71 admin `event_log` |
  | `conversations/[id]/draft-reply` | L34 pg `ai_reply_drafts` |
  | `channel-sessions/[id]` | L97 `indeterminado-tabela` (contagens do impacto da exclusão, DELETE `admin`) |
  | `demandas/[id]` | L105 admin `demandas` (update) |

  **O que a medição mudou na spec:** (1) o grupo C encolheu de 5 para 3, porque `ai/budget` PATCH e `agents/.../test` são `admin`;
  (2) `appointment_recovery_receipts` não é tabela protegida; (3) não existe categoria para classificar A/B (T1 necessária);
  (4) o `open_count` do `ai/inbox` também vaza. **Não medido:** o analisador foi rodado por arquivo, não pela suíte da varredura;
  a classificação de cada rota como A, B, C ou D segue sendo leitura (papel e ordem sessão→admin lidos em 2026-12-02).

## Aprovação
- [ ] **Spec aprovada por:** (revisor), em (data)
- [ ] **Q-1 a Q-5** respondidas e registradas acima: Q-1 e Q-4 confirmadas pelo dono (Sciuba, 2026-12-02); **Q-2, Q-3 e Q-5 aguardam o dono** (aceitas por cMoreiraSul)
