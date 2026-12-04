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
| **B. Só `manager`+ (ou `admin`)** | `ai/usage`, `ai/operator-metrics`, `ai/evolution`, `automation-rules/runs/[runId]/resend` (todas `manager`); `ai/budget` (GET `manager`, PATCH `admin`); `ai/agents/[id]/versions/[vid]/test` (POST `admin`) | A regra dá tudo a `manager`/`admin`: o resultado **não muda**, inclusive nas duas **escritas** de `admin` (`ai/budget` PATCH e `agents/.../test`): ninguém de outro setor as alcança. A varredura não confia em papel | **Classificar** (sai da lista) com o motivo "só manager+" e um teste do papel mínimo |
| **E. Preflight aberto a qualquer papel** (achado da T0 do PR 2, 2026-12-03) | `channel-sessions/[id]`: o `GET ?impact=1` chama `loadDeletionImpact`, que conta `conversations` e `messages` do canal com client admin, e o `GET` só autentica com `loadAuthUser`, **sem `requireRole`**: um `viewer` recebe as contagens da organização inteira. O `DELETE` é `admin`, mas **não é o que vaza** | O resultado **muda** se o preflight passar a exigir papel ou a contar só o visível; **não** é classificação | **Decidido (Q-6, Sciuba, 2026-12-03): exigir `admin` no preflight.** Entregue no #222; a rota virou `classificada` (`papel-minimo`, `admin`). Ver `05-revisao.md` |
| **C. Escrita com admin, para `agent`** | `ai/inbox/[id]` (PATCH), `ai/inbox/resolve-all` (POST), `demandas/[id]` (PATCH + RPC) | A regra de escrita é da T4b (RF-14 da #67; fora de escopo). **Cuidado declarado:** `resolve-all` resolve **todos** os avisos abertos da organização para um `agent`; com o setor ligado isso passa por cima do setor dos outros. Quem fecha é a T4b | **Fica na lista**, destino T4b. Não é T3.5. **A T4b inclui a mudança de código destas rotas**: elas escrevem com o client admin, que ignora a RLS, então a policy sozinha não as fecha |
| **D. Lê de verdade com admin e serve `agent`** | `ai/cases/[id]/reply` (agent; `pg` lê `agent_cases` com `join conversations`, sem visibilidade); `ai/inbox` (GET, agent; `agent_inbox_items` por admin, sem filtro) | São as duas em que o `agent` de outro setor recebe linha que a regra esconderia | **Migrar** (RF-1), com as ressalvas abaixo |

**Quantas, então:** **1** a migrar agora (`ai/cases/[id]/reply`; `ai/inbox` GET espera a T4b, Q-2), **2** a reclassificar como já protegidas (A), **6** a
reclassificar como `manager`+/`admin` (B), **1** com preflight aberto a qualquer papel (E, Q-6) e **3** que ficam para a T4b (C): 14 arquivos, 14 linhas (`ai/budget` é um arquivo só,
com GET `manager` e PATCH `admin`, e cai inteiro em B). **A estimativa da primeira versão ("7 rotas") e a do §1 antigo
("39 arquivos") não valem como escopo**; o escopo é este quadro, **conferido na T0 (`05-revisao.md`)**.

### Ressalvas do grupo D
- **`ai/cases/[id]/reply`:** o caso (`agent_cases`) tem `conversation_id`. A rota passa a decidir pela visibilidade **da
  conversa** do caso (`podeVerConversa`) antes de ler o resumo e de enviar. `404`, não `403` (não revelar que existe). É
  leitura **e** efeito (envia mensagem): o teste cobre os dois, o `agent` de outro setor não lê nem envia.
  **É um POST** (fecha o caso, avisa o lead, aciona o handoff) e por isso é uma **exceção declarada** ao "escrita é da T4b":
  aqui a leitura é o **portão** da ação, e o que se migra é esse portão, não a regra de escrita do banco. Sem ele o
  `agent` de outro setor age sobre uma conversa que não vê.
- **`ai/inbox` (GET):** `agent_inbox_items` ganhou `conversation_id` na T3.3b, **mas a regra de quem vê o aviso é da T4b**
  (a decisão "aviso sem conversa só para `manager`+" está no mapa e na spec da T3.3b, **não em policy**). Aplicar aqui uma
  regra que o banco ainda não tem criaria duas fontes da verdade. **Q-2 decidida: espera a T4b**, e a T4b **inclui a mudança de código desta rota** (ela lê com o client admin, que ignora a RLS: a policy sozinha não a fecha).
- **`open_count`** da mesma rota (`agent_inbox_items`, `count` por admin, L58) também sai da consulta filtrada se a rota
  migrar (RF-2): filtrar só a lista deixaria o contador contando o que a pessoa não vê.
- Os dois já usam o `organization_id` da sessão. A mudança é só o filtro de visibilidade, **na consulta**, nunca depois
  do `select` (T3.4 §2.4 e RF-2).

## 3. Decisão de design
**Uma rota, um commit, o mesmo molde** (só as do grupo D):
1. `carregarAtor` (com o papel efetivo de `requireRole`) e `carregarContexto`, **uma vez** por requisição, **falha fechada**;
2. o filtro do renderizador certo (`filtroPostgrest` no supabase-js; `fragmentoSql` em `pg`); **nunca** buscar ids e fazer `.in()`;
3. paginação e total saem da consulta filtrada;
4. a rota sai da lista `pessoa`, o **teto desce no mesmo commit** e o teste prova **quem não vê**.

Os grupos A e B **não recebem filtro novo**: recebem uma **classificação** em `excecoes.ts` (categoria nova ou motivo) e
um teste da propriedade em que ela se apoia (ordem sessão→admin; papel mínimo). **A T3.4 não tem categoria para isso**
(medido na T0, `05-revisao.md`): `Categoria` é `sistema | plataforma | pessoa | mcp | indeterminado`, as duas primeiras só entram
por prefixo e as três últimas são **dívida com destino**. Logo **a T1 é necessária, não condicional**, e ela **muda uma regra da
T3.4** ("só encolhe; para acrescentar, não acrescente"): nasce uma categoria permanente (`protegida-por-sessao` / `so-manager`)
com motivo obrigatório e **sem teto**. É por isso que a Q-1 pede decisão do dono, e não só do revisor desta spec.

**Classificar por ARQUIVO esconde a chamada nova.** Um arquivo classificado como protegido deixaria passar uma leitura admin
acrescentada depois. Por isso o teste da propriedade (CA-7) tem uma segunda metade: **a lista de chamadas admin do arquivo é
fixa** (o analisador roda sobre ele e o teste fixa quantas e onde), e uma chamada admin nova reprova até ser classificada.

### Alternativas recusadas
| Alternativa | Por que não |
|---|---|
| Aplicar a função nas 14 rotas | Em A e B seria segunda defesa sobre a RLS da sessão ou sobre o papel: "trocar uma defesa por duas" (RF-3), com carga de ator por requisição à toa (RNF-1) |
| Trocar o admin pela sessão onde ele lê | A razão do admin é própria de cada rota: tabela já revogada de `authenticated` (0241/0242), RPC, recibo privado |
| Migrar o GET do inbox agora pela regra do lead/conversa | A regra do aviso é da T4b; o filtro do servidor espelha o banco, não o adianta |
| Migrar os `_handler.ts` | Servem o MCP, que não tem usuário (T3.6) |

## 4. Medido na T0 e o que continua NÃO VERIFICADO
Medido em 2026-12-02 com o analisador da T3.4 sobre os 14 arquivos (`05-revisao.md`, "Medições"):
- (a) **Confirmado**: o analisador acusa 16 achados nos 14 arquivos (13 deles `admin`/`indeterminado-tabela`, 3 em `pg`), e o quadro do §2 bate arquivo a arquivo. Dois ajustes: o
  grupo C encolheu de 5 para 3 (`ai/budget` PATCH e `agents/.../test` são `admin`, e foram para B), e `appointment_recovery_receipts`
  **não** é tabela protegida (a agenda só é acusada por `followup_enrollments`).
- (b) **Respondido**: não há categoria para "protegida pela sessão" / "só manager+"; a T1 é necessária (§3).
- (c) **Respondido**: `ai/evolution` lê por tabela em variável (`indeterminado-tabela`); as tabelas que vão por admin são
  `event_log`, `ai_router_decisions` e `lead_state_transitions` (`TABELAS_SO_DO_SERVIDOR`). Não lê `conversations`. É B, `manager`.
- (e) **Respondido**: `ai/usage` lê `messages` **pela sessão** (só `created_at`) e `event_log` por admin com `select("created_at")`
  (só contagem por dia). Agregado, sem conteúdo. **Ressalva:** `automation-rules/runs/[runId]/resend` lê `event_log` com
  `select("*")` (o payload guarda trecho de mensagem); é `manager`+, então o resultado não muda, mas é a rota B que carrega conteúdo.
- (d) **Continua NÃO VERIFICADO**: o desempenho do filtro por recurso embutido em `ai/cases/[id]/reply` com volume (R-5 da T3.4).
- (f) **Continua NÃO VERIFICADO**: que o analisador vê `ai/cases/[id]/reply` como **uma** consulta (`pg`, L111, duas tabelas) e que
  o filtro entra nela sem trocar a forma de leitura.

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
| R-3 | Classificar A/B sem prova vira atalho para esconder dívida; e a classificação é por arquivo, então esconde a chamada admin NOVA | Cada classificação tem um teste da propriedade que a sustenta **e** fixa as chamadas admin do arquivo (§3) |
| R-4 | `resolve-all` e as escritas ficam abertas até a T4b; **e continuam abertas DEPOIS dela se a T4b só trouxer policy**, porque as quatro rotas (`ai/inbox` GET, `ai/inbox/[id]`, `resolve-all`, `demandas/[id]`) usam o client admin | **Declarado** (grupos C e D); a T4b **inclui a mudança de código dessas 4 rotas**, registrada na linha da T4b de `67-expediente-e-setor/04-tarefas.md` (revisão do Sciuba, 2026-12-02) |
| R-5 | Interruptor desligado: o efeito de hoje é só o do `visibility_mode` | Fragmento declara; o setor só aparece quando a T4b ligar |
