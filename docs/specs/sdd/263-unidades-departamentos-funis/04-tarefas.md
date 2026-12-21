# 04 — Tarefas e divisão em PRs

Cada PR é pequeno, independente e deixa o repo verde. Só começa depois que o estado do `README.md` for `aprovada`. Todo PR de schema leva a **tripla** (migration + apêndice no `baseline.sql` antes do bloco de varredura anon + linha no `MANIFEST.md`), os testes de invariante de isolamento descritos em [`03-testes.md`](03-testes.md), a prova pela tela quando toca UI, e o fragmento `.changes/` (`pnpm release:conferir`).

**Princípio de ordem** (o mesmo da #67, "T3 antes da T4b"): **primeiro as rotas passam a respeitar a regra, depois o banco a impõe, por último o interruptor liga.** Rota com client admin que contorna a RLS é o vazamento mais provável.

## Ordem de entrega

| PR | Conteúdo | Depende de | Schema | Efeito para quem já instalou | Fragmento |
|---|---|---|---|---|---|
| **PR0** | **O motor escuta `lead.won`, `lead.lost`, `lead.assigned`.** Mede o `entity_kind` do trigger; `EXPECTED_ENTITY_KIND`; `buildContext` para os três; aviso na tela de regras se existir regra antiga com esses gatilhos; teste do anti-laço (`caused_by_rule`). Atualiza o CLAUDE.md na parte que diz que a permissão por funil está fora do MVP (registro de que o cliente pediu). | — | não | **Regras já criadas com esses gatilhos passam a disparar** (antes nunca disparavam) | `capacidade_nova` |
| **PR1** | **Unidades**: `organization_units`, `departments.unit_id`; rotas `/units`; tela Unidades; campo "Unidade" em Departamentos; auditoria. Nenhuma regra de visibilidade muda. | — | sim | nenhum | `nada_mudou` (capacidade escondida atrás de tela nova: `capacidade_nova`) |
| **PR2** | **Número pertence a um departamento (#135)**: `channel_sessions.department_id`; ingestão põe `conversations.department_id`; tela de canais; conversas existentes não mudam (ato explícito, Q-12). Atualiza `02-design.md` §2.2 da #67 e o texto da #135. | PR1 (só para a tela mostrar a unidade; não é dependência de schema) | sim | número sem departamento: igual a hoje | `capacidade_nova` |
| **PR3** | **Funil pertence a um departamento + acesso por pessoa + gerente por unidade**: `crm_pipelines.department_id`, `user_pipeline_access`, `manager_units`, telas (bloco "Quem acessa", "Unidades que gerencia"), rotas `/pipelines/{id}/access`, `/users/{id}/units`. **Sem enforcement**: só guarda. | PR1 | sim | nenhum | `capacidade_nova` |
| **PR4a** | **Filtro no servidor**: `lib/visibilidade` ganha funil/unidade/contato (`podeVerFunil`, `podeVerContato`, alcance do gerente); aplicado em toda rota REST e ferramenta MCP que toca funil, card, contato, métricas, busca e notificação; varredura de AST. **Inventário (T-inventário)** das tabelas, rotas, Realtime e notificações (preenche o NÃO VERIFICADO 3). Ainda inerte com o interruptor desligado. | PR3 | não | nenhum | `nada_mudou` |
| **PR4b** | **Regra no banco**: `fn_can_view_pipeline`, `fn_can_view_lead` (3 args), degrau do gerente em `fn_can_view_conversation`, políticas de `crm_pipelines`, `crm_stages`, `crm_leads` e filhos; interruptor `unit_access` (lido, ainda sem tela). `tests/invariants/duas-unidades-nao-se-veem`, `acesso-por-funil`, `unit-access-desligado-igual-a-hoje`. **Medição de desempenho.** | PR4a | sim | desligado de fábrica: igual a hoje | `nada_mudou` |
| **PR4c** | Descarta a sobrecarga antiga de 2 argumentos de `fn_can_view_lead` depois de provar que nenhum chamador a usa (`fn-can-view-conversation-chamadores`, versão para lead). | PR4b | sim | nenhum | `nada_mudou` |
| **PR5** | **Contatos**: `fn_can_view_contact`, políticas de `contacts` e filhos, índices de apoio, `fn_contact_exists_by_document`, contrato `409 contact_exists_out_of_scope`, MCP. `tests/invariants/contato-so-pelo-vinculo`. | PR4b | sim | desligado: igual a hoje | `nada_mudou` |
| **PR6** | **Entrada do número e do agente**: `channel_sessions.entry_pipeline_id/entry_stage_id` com FKs compostas; `nascimento-do-lead` usa a entrada do número; 409 ao arquivar funil de entrada; aviso `entry_funnel_invalid`; aviso na publicação do agente. | PR2, PR3 | sim | sem entrada configurada: `is_default`, como hoje | `capacidade_nova` |
| **PR7** | **Passagem A→B**: `crm_lead_handoffs`, `fn_handoff_lead`, ação `handoff_to_pipeline`, validação de ciclo ao salvar, assistente na tela de regras, atividades, avisos `handoff_failed`. | PR0, PR3 (PR4b para o teste de visibilidade) | sim | nenhum até criar a regra | `capacidade_nova` |
| **PR8** | **Assistente de ativação**: tela "Acesso por unidade", pré-visualização em modo sombra, atalho explícito de liberação, `PATCH /organization/unit-access`, avisos `access_removed_with_cards` e `pipeline_moved_department`; mapa vivo `unidades-e-acesso.architecture.json`; jornada J23 no mapa de jornadas; specs e2e; documentação operacional (`docs/runbooks`). **É o único PR que permite ligar.** | PR4b, PR5, PR6, PR7 | não | nenhum até o admin ligar | `capacidade_nova` |

PR0, PR1, PR2 e PR3 são independentes entre si em schema e podem ir em paralelo, em branches separadas, cada uma atualizada com a `develop` antes de começar. Nenhum deles muda quem vê o quê.

## Tarefas por PR (tarefa pequena: teste que falha primeiro, depois o código)

### PR0 — motor escuta ganho/perda/atribuição
| # | Tarefa | Cobre | Feito |
|---|---|---|---|
| 0.1 | Medir o `entity_kind` que `fn_emit_event_on_lead_change` grava para `lead.won/lost/assigned` (consulta ao banco de teste) e registrar em `02-design.md` | NÃO VERIFICADO 2 | [x] (PR #265) |
| 0.2 | Teste: regra com gatilho `lead.won` dispara quando o card é marcado ganho; `lead.lost` e `lead.assigned` idem | RF-12 | [x] (PR #265) |
| 0.3 | Acrescentar os três eventos em `engine.handler.ts` e `EXPECTED_ENTITY_KIND`; `buildContext` | RF-12 | [x] (PR #265) |
| 0.4 | Teste do anti-laço: evento de card criado por regra não dispara regra | RF-13 | [x] (PR #265) |
| 0.5 | Aviso na tela de regras para regra antiga com esses gatilhos; i18n; fragmento | RF-16 | [x] (PR #265) |
| 0.6 | CLAUDE.md e PRD-01: registrar que `user_pipeline_access` passou a ser pedido por cliente real (referência a esta spec) | RF-3 | [x] (PR #265) |

### PR1 — Unidades
| # | Tarefa | Cobre | Feito |
|---|---|---|---|
| 1.1 | Migration + apêndice + MANIFEST: `organization_units`, `departments.unit_id`, RLS, `revoke` de qualquer função | RF-1 | [x] (PR #267) |
| 1.2 | Rotas `/api/v1/units` (Zod, audit, 409 `unit_not_empty`) e `PATCH /departments/{id}` com `unit_id` | RF-1 | [x] (PR #267) |
| 1.3 | Tela Unidades + porta em `registry.ts` + campo "Unidade" em Departamentos + i18n | RF-16 | [x] (PR #267) |
| 1.4 | Invariante: unidade só liga a departamento da mesma organização; apagar unidade com departamento falha | RF-1 | [x] (PR #267) |
| 1.5 | Prova pela tela (admin cria unidade e liga departamento) | RF-16 | [x] (PR #267) |

### PR2 — Número ↔ departamento (#135)
| # | Tarefa | Cobre | Feito |
|---|---|---|---|
| 2.1 | Migration: `channel_sessions.department_id` + FK composta | RF-9 | [x] (PR2) |
| 2.2 | Teste que falha: mensagem num número com departamento cria conversa sem setor (estado atual) → depois a ingestão grava `department_id` | CA-6 | [x] (PR2) |
| 2.3 | Tela de canais: seletor de departamento; `PATCH /channel-sessions/{id}` (o caminho real da rota) | RF-16 | [x] (PR2) |
| 2.4 | Grupo (`@g.us`) e conversa aberta manualmente: decisão registrada (Q-12) e coberta por teste | RF-9 | [ ] decisão registrada (Q-12); **falta o teste** de grupo e de conversa aberta à mão (achado da revisão do #268) |
| 2.5 | Corrigir o texto da #67 (`02-design.md` §2.2: "nasce sem setor") | doutrina 16 | [x] (PR2) |

### PR3 — Funil ↔ departamento, acesso por pessoa, gerente por unidade
| # | Tarefa | Cobre | Feito |
|---|---|---|---|
| 3.1 | Verificar `unique (id, organization_id)` em `crm_pipelines`/`crm_stages` (NÃO VERIFICADO 1, `02-design.md` §1) | — | [x] (PR3: **não existia** em `crm_pipelines`; a 0261 criou `(id, organization_id)` e `(id, department_id)`. `crm_stages` fica para o PR6) |
| 3.2 | Migration: `crm_pipelines.department_id`, `user_pipeline_access`, `manager_units` (FKs compostas, índices, RLS de escrita só `admin`) | RF-2, RF-3, RF-4 | [x] (PR3) |
| 3.3 | Rotas `PUT /pipelines/{id}/department` (rota própria: o PATCH do funil é de `manager` e esta decisão é do `admin`), `PUT /pipelines/{id}/access`, `PUT /team/{id}/units` e `PUT /team/{id}/pipelines` (o caminho real é `/team`), com audit antes/depois | RF-16 | [x] (PR3) |
| 3.4 | Telas: "Quem acessa este funil", "Unidades que gerencia", "Funis liberados" | RF-16 | [x] (PR3) |
| 3.5 | Invariantes: papel que escreve; usuário de outra organização recusado pela FK | RF-3, RF-4 | [x] (PR3) |

### PR4a/b/c — Regra de visibilidade
| # | Tarefa | Cobre | Feito |
|---|---|---|---|
| 4.1 | **Inventário** (como `06-inventario-t0.md` da T3.6): toda tabela com `contact_id`/`lead_id`/`conversation_id`, toda rota com client admin, todo canal Realtime, toda fonte de notificação | RNF-1 | [x] (PR4a: `06-inventario-4a.md`; 61 pontos medidos) |
| 4.2 | `lib/visibilidade`: `AtorDeVisibilidade` ganha funis e unidades; `podeVerFunil/Lead/Contato`; testes de tabela papel × objeto da §4 | RF-3 a RF-7 | [x] (PR4a: `regra.ts`/`carregar.ts`, `podeVerFunil`; `podeVerContato` fica no PR5) |
| 4.3 | Aplicar nas rotas e ferramentas MCP do inventário; varredura de AST reprova rota sem ator | RNF-1 | [ ] |
| 4.4 | Migration (PR4b): funções da §3.2, políticas da §3.3, interruptor; `revoke` das duas origens | RF-3 a RF-6, RF-14 | [x] (PR4b: migration 0262) |
| 4.5 | Invariantes `duas-unidades-nao-se-veem` e `acesso-por-funil` (com ramo negativo) | CA-1, CA-2, CA-3 | [x] (PR4b: `visibilidade-por-unidade.test.ts` cobre CA-1/2/3, Q-2/3/4/5/8) |
| 4.6 | `unit-access-desligado-igual-a-hoje`: varredura de combinações; baseline install e update sobre banco antigo | CA-10 | [x] (PR4b: bloco "DESLIGADO" do mesmo arquivo e a suíte existente sem edição) |
| 4.7 | Medição de desempenho; resultado em `03-testes.md` | RNF-2 | [ ] |
| 4.8 | (PR4c) descartar a sobrecarga antiga | RNF-3 | [x] (P1a do piloto: migration 0272; `fn-can-view-lead-sem-sobrecarga-antiga.test.ts`. Provado antes que a única chamadora era a própria de 3 argumentos) |

### PR5 — Contatos
| # | Tarefa | Cobre | Feito |
|---|---|---|---|
| 5.1 | Verificar `contacts.created_by_*` (para Q-6) e índices existentes | Q-6 | [x] (PR5: `contacts.created_by_user_id` já existe; `idx_crm_leads_org_contact` já existia, faltava `idx_conversations_org_contact`) |
| 5.2 | Migration: `fn_can_view_contact`, `fn_contact_exists_by_document`, políticas de `contacts` e filhos, índices | RF-7, RF-8 | [x] (PR5: migration 0263 para `contacts`; os filhos por `contact_id` seguem as políticas de card e conversa que já têm. Tabelas filhas com política só por organização ficam no inventário) |
| 5.3 | Handler de contato: filtro por ator; tradução do `23505` para `409 contact_exists_out_of_scope`; MCP | RF-8 | [x] REST (PR5: 409 no cadastro e na busca por CPF). **MCP pendente**: a busca de contato do token não passa pela RLS |
| 5.4 | Invariante e teste de contrato do CA-4 e CA-5 | CA-4, CA-5 | [x] (PR5: `contato-por-alcance.test.ts` e `contatos-cpf-fora-do-alcance.test.ts`) |

### PR6 — Entrada do número e do agente
| # | Tarefa | Cobre | Feito |
|---|---|---|---|
| 6.1 | Migration: colunas e FKs compostas; teste que a FK recusa funil de outro departamento | RF-10 | [x] (PR6: migration 0264 + `entrada-do-numero.test.ts`) |
| 6.2 | `nascimento-do-lead`: resolução número → `is_default` → aviso; teste do CA-7 | RF-10, RF-11 | [x] (PR6: `funilDeEntrada` com a entrada do número; `funil-de-entrada.test.ts`) |
| 6.3 | 409 ao arquivar funil de entrada; aviso `entry_funnel_invalid` | RF-17 | [x] 409 `pipeline_is_entry_of_channel` (PR6). **Pendente**: o item `entry_funnel_invalid` na Central (hoje só `logger.warn` e o lead cai no padrão) |
| 6.4 | Tela de canais (funil e etapa de entrada) e aviso na publicação do agente | RF-16 | [x] seletor de funil na tela de Conexões (PR6; a etapa é a primeira aberta, escolha de etapa só pela API). **Pendente**: aviso na publicação do agente |

### PR7 — Passagem A→B
| # | Tarefa | Cobre | Feito |
|---|---|---|---|
| 7.1 | Migration: `crm_lead_handoffs`, `fn_handoff_lead` (transação única), `revoke` | RF-12 | [x] (PR7: migration 0265, `passagem-entre-funis.test.ts`) |
| 7.2 | Ação `handoff_to_pipeline` + testes de idempotência e de `skip/link/create` | RF-12, RF-13 | [x] (PR7: ação `handoff_to_pipeline`; Q-11a: sempre cria, sem `skip`; dono `none/same/fixed`) |
| 7.3 | Validação de ciclo ao salvar; corte de 5 saltos | RF-13 | [x] (PR7: `handoff-ciclo.ts` e `validarPassagens` ao salvar; corte de 5 saltos no banco) |
| 7.4 | Autorização de quem configura (alcance de A e B) | RNF-1 | [x] (PR7: quem configura precisa ver os dois funis, sob a RLS) |
| 7.5 | Assistente na tela de regras; atividades; aviso `handoff_failed` | RF-16, RF-17 | [x] parcial (PR7: formulário na tela de regras e atividade nos dois cards). **Pendente**: aviso `handoff_failed` na Central (hoje o motivo vai ao registro da regra, aba Atividade) |

### PR8 — Assistente de ativação
| # | Tarefa | Cobre | Feito |
|---|---|---|---|
| 8.1 | Pré-visualização em modo sombra (aplica a regra nova sem ligar) | RF-14 | [x] (PR8: `fn_unit_access_preview` conta em modo leitura o que mudaria. Desvio: contagens por grupo, não uma simulação linha a linha da regra por pessoa) |
| 8.2 | Atalho explícito "liberar todos os funis atuais aos atendentes atuais" | RF-15 | [x] (PR8: `fn_unit_access_grant_all` + botão explícito) |
| 8.3 | `PATCH /organization/unit-access` (exige `department_isolation`), audit | RF-14 | [x] (PR8: `GET/PATCH /api/v1/settings/unit-access`, no padrão de `settings/department-isolation`; exige o isolamento por departamento **e as pendências de segurança fechadas** (409 `unit_access_blocked_by_pending_security`); audit `unit_access.changed`) |
| 8.4 | Avisos `access_removed_with_cards`, `pipeline_moved_department` | RF-17 | [x] parcial. **Feito:** `access_removed_with_cards` (um aviso por funil em que a pessoa tinha negócios abertos, com a contagem, só para gerente e admin; emitido dentro de `fn_substituir_vinculos_acesso`; prova em `tests/invariants/acesso-removido-avisa-gerente.test.ts`). **NÃO FEITO:** `pipeline_moved_department` (CA-11 pendente) |
| 8.5 | Mapa vivo, jornada J23, specs e2e, runbook; `pnpm test:shell` | todos | [x] parcial (PR8: mapa vivo, J23 no mapa de jornadas, e2e `acesso-por-unidade-assistente`, runbook). `pnpm test:shell` não se aplica (sem mudança de kit) |

## ⚠️ O interruptor `unit_access` NÃO pode ser ligado em produção até estas pendências fecharem
O assistente do PR8 existe e a regra funciona nas telas e na API de sessão, mas as pendências abaixo ficam abertas. Com a chave desligada
(o padrão) **nada muda** (provado por `visibilidade-chave-desligada-igual-a-antes.test.ts`).

**ONDE A TRAVA MORA (#276).** Estas pendências de segurança não são só prosa: a lista vive em `lib/visibilidade/pendencias-ativacao.ts`
(`PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO`), e o `PATCH /api/v1/settings/unit-access` com `enabled=true` responde 409
`unit_access_blocked_by_pending_security` (com `details.pending`) enquanto ela não estiver vazia, antes mesmo de olhar o isolamento
por departamento. O `GET` devolve a lista em `pending_security` e o assistente mostra o motivo com o botão desabilitado. Desligar
continua sempre permitido. **Fechar uma pendência exige tirá-la da constante**, no mesmo PR que a fecha, e riscá-la aqui; um teste
(`pendencias-ativacao.test.ts`) confere que cada item da constante ainda existe neste bloco. Esvaziada a constante, a trava se desfaz.
O item 5 ficou fora da constante porque está inteiro como feito (#272 e #274).

**De SEGURANÇA (visibilidade) — bloqueiam ligar:**
1. ~~Token de API/MCP não conhece funil (Q-9), e a busca de contato por token não aplica a regra (5.3).~~ **Fechado por decisão do dono (P1c do piloto, 2026-12-15, migration 0276):** só o administrador cria token, e os dados que o token lê são os da organização inteira, sem a regra de funil, unidade ou contato (o alcance de um admin, coerente com a matriz, linha C9; o papel do token vem do escopo `role:`, não de quem o criou). Travado por `tests/invariants/token-so-admin-cria.test.ts`: se a criação for aberta a outro papel, o teste reprova e exige o caminho completo (`actor_user_id` + pool sob RLS + teto em `ensureRole`), descrito em `docs/piloto/hierarquia-e-acesso.md`. Saiu da constante `PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO`.
2. ~~Os 61 pontos da varredura de AST de card, funil e etapa (4.3, `06-inventario-4a.md`), classificados um a um; relatórios e conversões com client administrativo.~~ **Feito no P1d-3 (migration 0280):** `crm_leads`, `crm_pipelines`, `crm_stages` e `crm_lead_links` entraram em `TABELAS_PROTEGIDAS` (29 tabelas) e cada arquivo acusado foi classificado, com o motivo, em `tests/unit/visibilidade-varredura.excecoes.ts`. Saiu da constante.
3. ~~Agendamentos sem conversa: definir o escopo dos agendamentos sem `conversation_id` e comprovar, com perfis de duas unidades, o isolamento da listagem e da leitura por ID.~~ **Feito (migrations 0280 e 0284, 2026-12-20):** o agendamento sem conversa segue o responsável e o gerente da unidade dele (`agenda_sem_conversa_*`, 0280); sem responsável, só o admin. A conexão e os eventos do Google (que guardam o título do compromisso) seguem o dono da conexão, e com o interruptor ligado a unidade dele (0284). Prova com duas unidades, na listagem, por ID, na escrita e na exclusão: `tests/invariants/agenda-por-unidade.test.ts` e `p1d3-contato-do-participante.test.ts`. Saiu da constante `PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO`.
4. ~~PR4c: descartar a sobrecarga de 2 argumentos de `fn_can_view_lead` (4.8), para não restar caminho sem funil.~~ **Feito no P1a do piloto (migration 0272).** Saiu da constante `PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO`.
5. As correções de RLS pedidas na revisão: ~~gerente cria funil~~ (corrigido no #272: a policy de SELECT lê o departamento da própria linha) e atendente cadastra contato com o interruptor ligado (`insert … returning`, #274), e o gerente editar funis (Q-7): **feito no #272**, com a chave ligada só o `admin` escreve em `crm_pipelines`; o gerente lê (`funil-criar-com-interruptor-ligado.test.ts`).
9. ~~Contato do participante do negócio (D-3 do piloto): a regra do contato olha o negócio principal e a conversa, não os participantes; quem vê o negócio vê "Fulano (indicador)" na lista e leva 404 ao abrir o contato. Não vaza dado (some em vez de aparecer), mas o piloto "sai já correto": uma linha a mais em `fn_can_view_contact`.~~ **Feito no P1d-3 do piloto (migration 0280):** `fn_can_view_contact` (e a cópia `fn_can_view_contact_ctx`) passam a olhar os participantes dos negócios que a pessoa vê; participante de negócio fora do alcance conta como vínculo (não vira órfão). Prova: `tests/invariants/p1d3-contato-do-participante.test.ts`. Saiu da constante `PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO`.
10. ~~Conversa sem departamento (D-4 do piloto): com o interruptor ligado, a conversa sem departamento atravessava unidades.~~ **Feito (migration 0285, 2026-12-21):** ligado, a conversa sem departamento, ou de departamento sem unidade, é só do admin, nas duas cópias da regra e no espelho TypeScript (`tests/invariants/d4-conversa-sem-unidade.test.ts`, `lib/visibilidade/unidades.test.ts`). O assistente recusa ligar enquanto houver número sem departamento ou funil de entrada, ou departamento sem unidade (`lib/visibilidade/estrutura-ativacao.ts`, 409 `unit_access_requires_structure`). Saiu da constante, que ficou vazia: a trava se desfez. **Fica para depois (não é vazamento, é regra mais estrita):** a decisão 7.0 item 4, acesso ao funil de entrada do número dar a conversa sem exigir ser membro do departamento; hoje o atendente segue precisando ser membro.

**De ACABAMENTO — não bloqueiam a segurança, mas a experiência:**
6. Avisos na Central: `pipeline_moved_department` (8.4, e com ele o CA-11; `access_removed_with_cards` já está feito), `entry_funnel_invalid` (6.3) e `handoff_failed` (7.5).
7. A lista de contatos explicar o 409 `cpf_in_use` na tela.
8. Medição de desempenho com 200 mil contatos (4.7).
9. ~~O rodízio de atendimento ignora o departamento do número (apontado na revisão do #268): conversa pode ser atribuída a quem não é do setor.~~ **Resolvido no #272** (commit `74b8416ba`): número com departamento só distribui a membros do setor.
