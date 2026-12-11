# 06 — Inventário de leitura de card, funil e etapa (PR4a)

Medido em 2026-12-07 acrescentando `crm_leads`, `crm_pipelines`, `crm_stages` e `crm_lead_links` à lista de tabelas
protegidas de `tests/unit/visibilidade-varredura.analisador.ts` e rodando a varredura: **61 pontos** em 27 arquivos. O
comando, para refazer a conta em vez de acreditar nesta tabela:

```bash
# acrescente as quatro tabelas a TABELAS_PROTEGIDAS (analisador) e rode
pnpm exec vitest run tests/unit/visibilidade-varredura.test.ts
```

A lista **não** entrou em `TABELAS_PROTEGIDAS` neste PR: com ela, a varredura reprova 61 pontos de uma vez, e classificar
cada um (ator de pessoa, `sistema` com motivo, ou o filtro novo) é trabalho que merece PR próprio. O que protege os
caminhos de PESSOA hoje, com o interruptor ligado, é a **RLS** (migration 0262): rota que lê com o client de sessão já
recebe só os funis e cards que a pessoa vê.

## Como cada grupo é protegido

| Grupo | Pontos (arquivos) | Cliente | Proteção com `unit_access` ligado |
|---|---|---|---|
| Rotas de funis e etapas (`app/api/v1/pipelines/**`, `/leads/**`, board) | `_funis.ts`, `_handler.ts` | sessão | RLS (0262): `crm_pipelines`, `crm_stages`, `crm_leads` |
| Telas e actions de configuração (`montarQuadro`, `followup-flows/publish`, `companies/_handler`) | 5 | sessão ou admin de `admin` | `montarQuadro`/`publish` são de `admin` (vê tudo); `companies/_handler` lê o card por contato: **PR5 (contatos)** |
| Operações do runtime do agente (`stage-operations`, `agent-stage-sync`, `handoff-stage-move`, `appointment-stage-move`, `encerramento`, `nascimento-do-lead`) | 26 | admin | `sistema` por desenho: o agente nativo é `ATOR_DO_RUNTIME_NATIVO`; escreve só em `pipeline_ids` (inalterado). **Não é pessoa** |
| Automação e operação (`automation/engine`, `operacao/*`, `instalacao/retrato`) | 8 | admin | `sistema` (motor, sem pessoa) |
| Push e inbox (`notifications/push.handler`, `inbox/atividade-de-comando`) | 3 | admin | o destinatário passa por `carregarAtores(..., contexto)`; o card em si é só o rótulo do aviso |
| MCP (`mcp/tools/leads`, `retencao`) | 3 | admin com ator `token` | **PENDENTE**: o token `departments` deve ver só os funis dos departamentos do token (design §4, Q-9). Hoje o token lê todos os cards. Item aberto do PR4a |
| Relatórios e conversões (`conversoes/*`, `leads/agent-activity`, `leads/radar`) | 4 | admin / `pg` | **PENDENTE**: precisam filtrar pelo ator quando houver pessoa; hoje são de `admin`/sistema |

## Contatos (PR5): o que ficou
- **MCP**: a busca de contato do token usa o client do servidor e não passa pela RLS de `contacts`; a regra "só `exists`" para
  CPF fora do alcance (RF-8) ainda não foi aplicada ali.
- **Tabelas filhas por `contact_id`** cuja política é só por organização (consentimentos, notas de contato, pedidos, tarefas,
  capturas de webhook) continuam legíveis por quem não vê o contato. Medido por leitura do baseline: `lgpd_requests`, `orders`,
  `webhook_lead_captures`, `crm_tasks`, `contact_field_proposals` (as duas últimas já seguem conversa/lead por 0254).
- **Tela**: a lista de contatos ainda não explica o `409 contact_exists_out_of_scope` (mostra o erro genérico).

## O que fica de fora do PR4a, dito com todas as letras
1. **Extensão da varredura de AST** às quatro tabelas (4.3): abre 61 pontos; vira PR próprio com a classificação ponto a ponto.
2. **Filtro de token MCP por funil** (Q-9): o `AlcanceDoToken` não conhece funil.
3. **Relatórios por unidade** com client admin.

Nenhum dos três vaza nada **enquanto `unit_access` estiver desligado**, que é o estado de toda instalação até o assistente
do PR8. O assistente só poderá ligar com estes três itens fechados.
