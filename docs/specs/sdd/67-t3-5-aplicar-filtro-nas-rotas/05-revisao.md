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
| 2026-12-02 | Q-2 | **`ai/inbox` (GET) espera a T4b.** Fica na lista com destino T4b | A T3.5 migra **1** rota (`ai/cases/[id]/reply`); T4 vira "não se aplica" | Sciuba (dono), em 2026-12-02, no comentário do #206 (também aceita por cMoreiraSul) |
| 2026-12-02 | Q-3 | **Dois PRs:** grupo D (muda resultado) e classificações A e B (não muda) | Ordem de `04-tarefas.md`: PR 1 = T2/T3 (+T6 e T7 do que migra); PR 2 = T1/T5 | Sciuba (dono), em 2026-12-02, no comentário do #206 (também aceita por cMoreiraSul) |
| 2026-12-02 | Q-4 | **Sim.** As escritas de `agent` com admin (`ai/inbox/[id]`, `resolve-all`, `demandas/[id]`) ficam abertas até a T4b, declarado no fragmento | R-4 mantido; fragmento diz que `resolve-all` de um `agent` ainda alcança avisos de outros setores até a T4b | Sciuba (dono), em 2026-12-02, no review do #206 (também aceita por cMoreiraSul) |
| 2026-12-02 | Q-5 | **`capacidade_nova`**, dizendo que o `agent` em `own` passa a ver menos em `ai/cases/[id]/reply` | Texto do fragmento da T7 | Sciuba (dono), em 2026-12-02, no comentário do #206 (também aceita por cMoreiraSul) |
| 2026-12-03 | Q-6 | **Exigir `admin`** no preflight `GET /channel-sessions/[id]?impact=1`, o mesmo papel do `DELETE`; o health check (sem `?impact=1`) segue aberto | Rota vira classificação B (`papel-minimo`, `admin`) e **muda o resultado** para quem não é admin (403); fragmento `alterado` | Sciuba (dono), no [comentário do #213](https://github.com/itConesul/CRMPI/pull/213#issuecomment-7397707926) |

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

- **T0 do PR 2 (feita em 2026-12-03, sobre `42a30b6`):** `analisar()` sobre os 14 arquivos `pessoa`, por teste descartável (não commitado).
  Os **16 achados e os 14 arquivos batem com a medição de 2026-12-02**, linha a linha (a rota `ai/cases/[id]/reply` ainda consta
  porque o #213, que a migra, não está mergeado). Papel e ordem sessão→admin **lidos de novo** no código:
  `agenda/agendamentos/[id]` (`viewer`, sessão L20 e admin só em L35/L44) e `conversations/[id]/draft-reply` (`agent`, sessão L19 e `pg` só depois) confirmam o grupo A;
  `ai/usage`, `ai/operator-metrics`, `ai/evolution`, `automation-rules/runs/[runId]/resend` e `ai/budget` GET são `manager`; `ai/budget` PATCH e `ai/agents/.../test` são `admin` (grupo B confirmado para 6 rotas).
  **CORREÇÃO:** `channel-sessions/[id]` **não é B**. O `GET ?impact=1` (L127-150) chama `loadDeletionImpact` (admin, `conversations` e `messages` do canal) com
  `loadAuthUser` e **sem `requireRole`**; só o `DELETE` (L285) exige `admin`. A tela `ConnectionsClient.tsx:534` o chama. Devolve **contagens**, não conteúdo, mas cruza setores. Virou o **grupo E** de `02-design.md` §2.

| # | Pergunta nova (T0 do PR 2) | Recomendação | Por que importa |
|---|---|---|---|
| **Q-6** | O preflight `GET /channel-sessions/[id]?impact=1`: **exigir `manager`+** (ou `admin`) para pedir o impacto, ou **contar só o visível**? | **Exigir `admin`**, o mesmo papel do `DELETE` que ele antecede: o preflight existe para a tela de exclusão, e a contagem "do que o agent vê" não responde à pergunta "posso excluir". Vira classificação B com teste do papel mínimo, e **muda o resultado** para quem não é admin | Decide se o PR 2 classifica 6 ou 7 rotas, e se a T3.5 muda mais um resultado (fragmento) |

## Entregas (registradas depois dos merges)
Os três PRs de código estão na `develop`. Cada linha cita o que o próprio PR mediu; **nada aqui foi re-medido neste PR de documentação**.

| PR | Merge | O que entregou | Tarefas |
|---|---|---|---|
| [#213](https://github.com/itConesul/CRMPI/pull/213) | `10b587c` (2026-12-03) | `ai/cases/[id]/reply` filtra a consulta do caso por `regraEfetiva` + `fragmentoSql`; caso escondido responde **`404`**, sem transição, fila nem handoff; falha ao carregar o ator responde `500` sem consultar o caso. Teto `pessoa` 14 → 13. Fragmento `agent-so-responde-caso-que-ve` (`capacidade_nova`, Q-5). Mapa vivo: nó `rotareply` com 2 arestas | T2, T3, T6, T7 |
| [#217](https://github.com/itConesul/CRMPI/pull/217) | `57c6655` (2026-12-04) | 8 rotas dos grupos A e B classificadas (`classificada`, uma rota por commit, com teste da propriedade e leituras admin fixas). Nenhum resultado muda. Teto `pessoa` 13 → 5. A categoria permanente nasceu no [#216](https://github.com/itConesul/CRMPI/pull/216) | T1, T5, T6 |
| [#222](https://github.com/itConesul/CRMPI/pull/222) | `bc72a65` (2026-12-04) | Q-6: `?impact=1` exige `admin` (com `allowPlatformAdmin`) **antes** da leitura do canal e de criar o client admin; `channel-sessions/[id]` vira `classificada` (`papel-minimo`, `admin`). Teto `pessoa` 5 → **4**. Fragmento `preflight-de-exclusao-do-canal-so-admin` (`alterado`) | Q-6, T5, T6 |

**Estado final da lista `pessoa` (teto 4):** `ai/inbox` (GET), `ai/inbox/[id]`, `ai/inbox/resolve-all` e `demandas/[id]`, todas com destino **T4b** (Q-2 e Q-4). A soma fecha: 14 arquivos medidos = 1 migrado (#213) + 9 classificados (8 do #217 + `channel-sessions/[id]` do #222) + 4 que esperam a T4b.

**O que fica de fora, por decisão ou por não ter sido feito:**
- **CA-2** foi provado em Postgres real **só para `ai/cases/[id]/reply`** (`tests/invariants/ai-cases-reply-visibilidade.test.ts`, no #213, que lê o SQL da própria rota). O arquivo `tests/invariants/rotas-de-pessoa-visibilidade.test.ts` que `03-testes.md` previa **não foi criado**: com 1 rota migrada, o invariante por rota é o que existe. As rotas de `ai/inbox` (GET) migram na T4b e levam o CA-2 delas.
- **CA-3** não se aplica à rota migrada (POST de item único, sem paginação).
- **Tela:** o botão de excluir canal não é filtrado por papel. Para `agent` e `manager`, o diálogo cai no ramo de erro genérico existente e o `DELETE` segue devolvendo 403. Mensagem própria ou botão escondido seriam outro PR, **a decidir pelo dono**; nenhum e2e abre esse diálogo.
- **DoD 16 (afirmação de estado):** uma busca por frases do tipo "o `agent` vê tudo" / "devolve tudo da organização" nos `.md` de `docs/`, fora desta spec, não achou ocorrência. É uma busca por padrão, **não** uma leitura dos documentos de autoridade.
- `test:unit` completo, `test:db` e e2e foram do CI de cada PR, como declarado em cada corpo.

## Aprovação
- [x] **Spec aprovada por:** cMoreiraSul, em 2026-12-03 (as decisões Q-1 a Q-5 já estavam confirmadas pelo dono, Sciuba, em 2026-12-02). Implementação iniciada: PR 1 (grupo D) no #213
- [x] **Q-1 a Q-5** respondidas e registradas acima (as cinco confirmadas pelo dono, Sciuba, em 2026-12-02)
