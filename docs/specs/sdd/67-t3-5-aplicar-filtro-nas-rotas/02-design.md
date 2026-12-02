# 02 — Design

**Verificado em:** `f38dc38` (develop, 2026-12-02), por leitura das 14 rotas da lista `pessoa`. **Reescrita da versão de
`a28f695` (2026-11-30)**, que estava errada em dois pontos: os pré-requisitos já foram cumpridos (§1) e a triagem por
arquivo escondia que **a maioria das 14 rotas não precisa da função** (§2).

## 1. O que mudou desde a primeira versão (verificado)
- **T3.4 está na `develop`** (#160): `lib/visibilidade/` (`regra.ts`, `filtros.ts`, `carregar.ts`) e a varredura
  (`tests/unit/visibilidade-varredura.*`). Teto hoje: `{ pessoa: 14, mcp: 6, indeterminado: 25 }` (`excecoes.ts`).
- **O push (#120) está feito** (#189, #191, #199): pré-requisito 2 cumprido.
- **T3.3 e a T3.3b** (`crm_lead_activities.conversation_id`, `agent_inbox_items.conversation_id`) estão na `develop` (o
  código da T3.3b está no #203). `leads/proposals` **não está mais** na lista `pessoa`.
- **O interruptor continua desligado** e a RLS de setor só liga na T4b. Esta tarefa **não muda resultado nenhum** enquanto
  `department_isolation.enabled` for falso, exceto pelo `visibility_mode` (R-5).

## 2. Triagem por chamada das 14 rotas `pessoa` (lida em 2026-12-02)

A lista de `excecoes.ts` é **por arquivo**. Lida por chamada, ela se divide em quatro:

| Grupo | Rotas | Por quê | Destino |
|---|---|---|---|
| **A. Lê pela sessão a entidade que dá acesso, e só depois usa admin/`pg`** | `agenda/agendamentos/[id]` (viewer: lê `calendar_appointments` pela sessão e só então `appointment_recovery_receipts` e `followup_enrollments`, por id da linha já provada); `conversations/[id]/draft-reply` (agent: lê `conversations` pela sessão, `404` se a RLS a esconde, e só então `ai_reply_drafts` por `pg` com o id provado) | A RLS da sessão **já é a defesa**; o admin/`pg` lê filhos de uma entidade que a pessoa provou ver (RF-3) | **Classificar**, não filtrar. Sai da lista com teste que prova a ordem (sessão primeiro) |
| **B. Só `manager`+** | `ai/usage`, `ai/operator-metrics`, `ai/evolution`, `automation-rules/runs/[runId]/resend`, `ai/budget` (GET), `channel-sessions/[id]` (DELETE `admin`; as contagens de `conversations`/`messages` são o impacto da exclusão) | A regra dá tudo a `manager`/`admin`: o resultado **não muda**. A varredura não confia em papel | **Classificar** (sai da lista) com o motivo "só manager+" e um teste do papel mínimo |
| **C. Escrita com admin** | `ai/inbox/[id]` (PATCH), `ai/inbox/resolve-all` (POST), `demandas/[id]` (PATCH + RPC), `ai/budget` (PATCH), `ai/agents/[id]/versions/[vid]/test` (POST, admin) | A regra de escrita é da T4b (RF-14 da #67; fora de escopo). **Cuidado declarado:** `resolve-all` resolve **todos** os avisos abertos da organização para um `agent`; com o setor ligado isso passa por cima do setor dos outros. Quem fecha é a T4b | **Fica na lista**, destino T4b. Não é T3.5 |
| **D. Lê de verdade com admin e serve `agent`** | `ai/cases/[id]/reply` (agent; `pg` lê `agent_cases` com `join conversations`, sem visibilidade); `ai/inbox` (GET, agent; `agent_inbox_items` por admin, sem filtro) | São as duas em que o `agent` de outro setor recebe linha que a regra esconderia | **Migrar** (RF-1), com as ressalvas abaixo |

**Quantas, então:** **2** a migrar (D), **2** a reclassificar como já protegidas (A), **6** a reclassificar como
`manager`+ (B) e **5** que ficam para a T4b (C): 15 linhas para 14 arquivos, porque `ai/budget` aparece em B (GET) e em C (PATCH).
**A estimativa da primeira versão ("7 rotas") e a do §1 antigo ("39 arquivos") não valem como escopo**; o escopo é este
quadro, **a confirmar por chamada na T0**.

### Ressalvas do grupo D
- **`ai/cases/[id]/reply`:** o caso (`agent_cases`) tem `conversation_id`. A rota passa a decidir pela visibilidade **da
  conversa** do caso (`podeVerConversa`) antes de ler o resumo e de enviar. `404`, não `403` (não revelar que existe). É
  leitura **e** efeito (envia mensagem): o teste cobre os dois, o `agent` de outro setor não lê nem envia.
- **`ai/inbox` (GET):** `agent_inbox_items` ganhou `conversation_id` na T3.3b, **mas a regra de quem vê o aviso é da T4b**
  (a decisão "aviso sem conversa só para `manager`+" está no mapa e na spec da T3.3b, **não em policy**). Aplicar aqui uma
  regra que o banco ainda não tem criaria duas fontes da verdade. **A Q-2 decide** se esta rota entra na T3.5 ou espera a T4b.
- Os dois já usam o `organization_id` da sessão. A mudança é só o filtro de visibilidade, **na consulta**, nunca depois
  do `select` (T3.4 §2.4 e RF-2).

## 3. Decisão de design
**Uma rota, um commit, o mesmo molde** (só as do grupo D):
1. `carregarAtor` (com o papel efetivo de `requireRole`) e `carregarContexto`, **uma vez** por requisição, **falha fechada**;
2. o filtro do renderizador certo (`filtroPostgrest` no supabase-js; `fragmentoSql` em `pg`); **nunca** buscar ids e fazer `.in()`;
3. paginação e total saem da consulta filtrada;
4. a rota sai da lista `pessoa`, o **teto desce no mesmo commit** e o teste prova **quem não vê**.

Os grupos A e B **não recebem filtro novo**: recebem uma **classificação** em `excecoes.ts` (categoria nova ou motivo) e
um teste da propriedade em que ela se apoia (ordem sessão→admin; papel mínimo). Se a T3.4 não tem categoria para isso,
**criá-la é a T1** (NÃO VERIFICADO (b)).

### Alternativas recusadas
| Alternativa | Por que não |
|---|---|
| Aplicar a função nas 14 rotas | Em A e B seria segunda defesa sobre a RLS da sessão ou sobre o papel: "trocar uma defesa por duas" (RF-3), com carga de ator por requisição à toa (RNF-1) |
| Trocar o admin pela sessão onde ele lê | A razão do admin é própria de cada rota: tabela já revogada de `authenticated` (0241/0242), RPC, recibo privado |
| Migrar o GET do inbox agora pela regra do lead/conversa | A regra do aviso é da T4b; o filtro do servidor espelha o banco, não o adianta |
| Migrar os `_handler.ts` | Servem o MCP, que não tem usuário (T3.6) |

## 4. NÃO VERIFICADO (a T0 mede antes de qualquer código)
- (a) A **classificação por chamada** pelo analisador da T3.4 sobre a árvore real: o quadro do §2 vem de **leitura**.
- (b) Se a varredura deixa uma rota do grupo A/B sair da lista com **motivo**, ou exige a função. Se exigir, a categoria
  nova é parte da T3.5 (mudança em `excecoes.ts`/analisador, não em rota).
- (c) Se `ai/evolution` lê **conversa**: pela leitura só lê telemetria e `ai_agent_runs` pelo admin; se não lê, é B sem função.
- (d) O desempenho do filtro por recurso embutido em `ai/cases/[id]/reply` com volume (R-5 da T3.4).
- (e) Que `ai/usage` (`messages` pela sessão, `event_log` por admin) devolve só agregado, nunca conteúdo.

## 5. Living System Checklist
- **Entrada/saída:** entrada, o ator da sessão; saída, a linha omitida a quem não a vê. Consumidor: a varredura da T3.4.
- **Aparece na tela:** sim, nas duas rotas do grupo D (Central e resposta de caso mostram menos a `agent` em `own`).
- **Laço de retorno (invariante 7):** rota que erra para **mostrar demais** é acusada pela varredura (teto); a que erra
  para **esconder demais** aparece como "sumiu" e é pega pelo teste de duas equipes (T3.7). Falha de ator é erro, não filtro aberto.
- **Mapa vivo:** aresta "rota de pessoa → visibilidade no servidor" em `docs/architecture/expediente-e-setor.architecture.json`.
- **Impacto:** sem schema, sem RLS, sem rota nova nem tela nova. API: mudança de resultado em até **duas** rotas (declarada).

## 6. Riscos
| # | Risco | Mitigação |
|---|---|---|
| R-1 | A T0 achar mais ou menos que as 2 rotas do grupo D | Mede por chamada antes do código e corrige o §2 |
| R-2 | Esconder demais (setor nulo, dono) | Matriz da T3.4 (paridade com o banco) e teste por rota com os casos de borda |
| R-3 | Classificar A/B sem prova vira atalho para esconder dívida | Cada classificação tem um teste da propriedade que a sustenta |
| R-4 | `resolve-all` e as escritas ficam abertas até a T4b | **Declarado** (grupo C); é a razão de a T4b só ligar depois |
| R-5 | Interruptor desligado: o efeito de hoje é só o do `visibility_mode` | Fragmento declara; o setor só aparece quando a T4b ligar |
