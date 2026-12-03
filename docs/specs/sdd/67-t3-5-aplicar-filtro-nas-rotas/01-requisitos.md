# 01 — Requisitos

## Contexto
`app/api/v1/**` mistura dois clients: o da **sessão** (a RLS vale) e o **admin** (a RLS não vale). Rota que lê conversa com
admin entrega tudo da organização a quem a chamou, inclusive a um `agent` que a regra de visibilidade esconderia. A T3.4
criou a régua; esta tarefa a aplica.

## Requisitos funcionais
- **RF-1** Toda rota que **serve uma pessoa**, lê com client admin uma **conversa** ou tabela do F6 **cuja regra já está decidida**, **sem provar antes pela sessão que a pessoa vê a entidade**, e
  não passa pelo módulo `lib/visibilidade/`, passa a passar: o `agent` de outro setor (ou fora do modo `own`) não recebe a linha.
- **RF-2** A **paginação e os totais** saem da consulta já filtrada (`meta.total`, `has_more`): nunca filtrar depois do `select`
  (T3.4 §2.5).
- **RF-3** Rota que já lê **com a sessão** não muda: a RLS é a defesa e a T4b é quem a endurece. Migrar para o módulo seria
  trocar uma defesa por duas.
- **RF-4** Cada rota migrada **sai** da lista de exceções `pessoa` da varredura da T3.4, e o **teto** desce no mesmo commit.
- **RF-5** Falha fechada: se o ator não carrega, a rota responde erro, não "sem filtro" (T3.4 §2.6).
- **RF-6** (cumprido fora desta spec) `leads/proposals` já saiu da lista `pessoa`; a regra "lead E conversa" da atividade segue com a T4b. Nenhuma rota desta tarefa depende disso.

## Requisitos não funcionais
- **RNF-1** Nenhuma rota piora de desempenho de forma mensurável: o filtro vai na consulta, não em N consultas.
- **RNF-2** Rota que o MCP também chama (`*/_handler.ts`) **não** é migrada aqui: é a T3.6.

## Fora de escopo (por decisão)
- **Escrita** (`insert`/`update`/`delete`): a regra de escrita é a T4b, no banco (RF-14 da #67). **Uma exceção declarada:**
  `ai/cases/[id]/reply` é um POST, mas a leitura que se migra é o **portão** da ação (`02-design.md` §2, ressalvas do grupo D).
- **O MCP** e os handlers compartilhados com ele (T3.6, spec própria).
- **Tabela sem regra decidida** (`lead_notes`, `demandas`, e `agent_inbox_items` para o aviso **sem conversa**): a regra delas é
  da T4b. A T3.3b deu `conversation_id` ao aviso (banco #201, código #203), mas a coluna fica nula nos avisos de contato e de
  agendamento (Q-1 e Q-2 da T3.3b), e a regra "aviso sem conversa só para `manager`+" ainda não é policy. Por isso `ai/inbox`
  (GET) espera a T4b (Q-2 decidida em 2026-12-02, `05-revisao.md`).
- **Notas internas** (`conversation_notes`): a spec da #137 (PR #155) já decide visibilidade e tempo real; esta tarefa **não** duplica.
- **Rotas `sistema` e `plataforma`** (cron, webhook, worker, `admin/**`): isentas por categoria na T3.4.
- A **policy RLS** e o interruptor de setor (T4b).

## Acrescentado na reescrita (2026-12-02)
- **RF-7** Rota que **já prova pela sessão** que a pessoa vê a entidade antes de ler filhos com admin/`pg`, ou que só admite
  `manager`+, **não ganha filtro**: é **classificada** (motivo + teste da propriedade) e sai da lista `pessoa`. Ver `02-design.md` §2, grupos A e B.
- **RF-8** Rota de **escrita** com admin **para `agent`** (`ai/inbox/[id]`, `ai/inbox/resolve-all`, `demandas/[id]`) **fica na
  lista** com destino T4b. Está declarado, não esquecido. As escritas só de `admin` (`ai/budget` PATCH, `ai/agents/.../test`)
  não ficam: o resultado não muda, e vão para a classificação B (RF-7).
