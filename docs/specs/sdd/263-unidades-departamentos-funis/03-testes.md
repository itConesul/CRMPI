# 03 — Testes e provas

## Matriz de aceite
| Critério | Prova | Tipo | Arquivo / comando | Evidência |
|---|---|---|---|---|
| CA-1 | Banco fresco (baseline) com 2 unidades, 1 departamento e 1 funil em cada, com cards, conversas e contatos exclusivos e 1 contato compartilhado. Como `manager` só da Conesul, `select` em `crm_pipelines`, `crm_leads`, `conversations`, `contacts`, `crm_lead_activities` devolve zero linha da Montanes. Repetido para API REST e MCP (token `departments`). | invariante + unit | `tests/invariants/duas-unidades-nao-se-veem.test.ts`, `tests/unit/unidades.alcance.test.ts` | preencher |
| CA-2 | Mesmo banco: `agent` membro do departamento, sem linha em `user_pipeline_access`, lê zero card; com a linha de um funil lê os cards dele (respeitando `own`, `own_and_unassigned`, `all`) e zero do outro. Varre os 3 modos. | invariante | `tests/invariants/acesso-por-funil.test.ts` | preencher |
| CA-3 | `admin` e admin da plataforma leem as duas unidades. | invariante | `tests/invariants/duas-unidades-nao-se-veem.test.ts` | preencher |
| CA-4 | Contato compartilhado: o gerente de cada unidade o vê com cards/conversas só da sua; `agent` vê só com vínculo visível. Contato órfão conforme a decisão de Q-6. | invariante | `tests/invariants/contato-so-pelo-vinculo.test.ts` | preencher |
| CA-5 | `GET /contacts?document=` e `POST /contacts` com CPF existente fora do alcance: status 409, corpo `contact_exists_out_of_scope`, sem nenhum campo do contato (compara o JSON inteiro com a lista permitida). `fn_contact_exists_by_document` devolve só booleano. | unit (contrato) + invariante | `tests/unit/contatos-cpf-fora-do-alcance.test.ts`, `tests/invariants/contato-so-pelo-vinculo.test.ts` | preencher |
| CA-6 | Webhook de mensagem num número com `department_id = X` cria conversa com `department_id = X`; `agent` de outro setor não a lê. Número sem departamento: sem setor, como hoje. | invariante + unit | `tests/invariants/numero-poe-conversa-no-setor.test.ts`, `lib/ingest/*.test.ts` | preencher |
| CA-7 | `update channel_sessions set entry_pipeline_id = <funil de outro departamento>` é recusado pela FK composta; sem departamento no número, também. Lead nascido de conversa nesse número cai no funil/etapa de entrada; sem entrada configurada, no `is_default`. | invariante + unit | `tests/invariants/entrada-do-numero.test.ts`, `lib/leads/nascimento-do-lead.test.ts` | preencher |
| CA-8 | Evento `lead.won` entregue duas vezes → 1 card em B, 1 linha em `crm_lead_handoffs`, card de A `won`, atividade nos dois cards. Contato com card aberto em B → cria outro card mesmo assim (Q-11a). | unit + invariante | `lib/automation/actions/handoff-to-pipeline.test.ts`, `tests/invariants/handoff-idempotente.test.ts` | preencher |
| CA-9 | Salvar regra que fecha ciclo → 422 `handoff_cycle`. Cadeia A→B→C funciona (cada salto por um ganho novo). Cadeia com 5 saltos é cortada. | unit | `lib/automation/handoff-ciclo.test.ts`, `lib/automation/engine.anti-laco.test.ts` | preencher |
| CA-10 | **Suíte inteira existente, sem nenhuma edição de teste, passa com `unit_access` desligado.** Mais: as funções novas, com o interruptor desligado, devolvem o mesmo que as antigas numa varredura de combinações (papel × `visibility_mode` × departamento). Baseline aplicado em modo install e em modo update (idempotência) sobre um banco **antigo** (sem unidades). | invariante + medição | `pnpm test:unit`, `pnpm test:db`, `tests/invariants/unit-access-desligado-igual-a-hoje.test.ts` | preencher |
| CA-11 | Remover o acesso de um atendente a um funil com 3 cards dele: os 3 seguem com o dono; existe 1 item `access_removed_with_cards` com contagem 3 na Central do gerente. | invariante + e2e | `tests/invariants/acesso-removido-avisa.test.ts` | preencher |
| CA-12 | `PATCH` que arquiva o funil de entrada de um número → 409 `pipeline_is_entry_of_channel`. Forçando o estado inválido por SQL, o lead nasce no `is_default` e existe item `entry_funnel_invalid`. | unit + invariante | `lib/leads/nascimento-do-lead.test.ts`, `tests/invariants/entrada-do-numero.test.ts` | preencher |

Tipos: `unit` (`pnpm test:unit`, sem caminho) · `invariante` (`pnpm test:db`) · `e2e` (Playwright, pela tela) · `medição`.

## Fixture comum dos invariantes
Uma organização "Cone Sul" com: unidades **Conesul** e **Montanes**; departamentos PI (Conesul) e Jurídico (Montanes); um funil por departamento; usuários `admin`, `gerente_conesul` (só Conesul), `gerente_montanes`, `gerente_sem_unidade`, `agente_pi_com_acesso`, `agente_pi_sem_acesso`, `agente_multi` (membro dos dois departamentos, acesso a um funil), `viewer`; contatos: um da PI, um do Jurídico, um dos dois, um órfão. Estende `tests/e2e/helpers/duas-equipes.ts` (e o espelho para invariantes), em vez de criar fixture paralela. **Cada teste prova também o ramo negativo**: tira a linha de acesso/unidade e confere que a leitura some (um teste que só prova "vê" não vigia nada).

## Testes de que a regra não regride
- `tests/invariants/hardening-definer-varredura.test.ts` (já existe) cobre as funções `security definer` novas: elas têm de sair **sem `EXECUTE` para `anon` e `PUBLIC`**.
- `tests/unit/varredura-anon-e-o-ultimo-bloco.test.ts`: o apêndice entra antes do bloco final.
- `tests/invariants/fn-can-view-conversation-chamadores.test.ts` (já existe): cobre toda chamada da função ao ganhar o degrau do gerente.
- Varredura de AST das rotas com client admin que tocam funil/card/contato, como em `67-t3-5`: toda rota nova ou existente declara o ator e passa pelo filtro, ou entra na allowlist **com justificativa**.
- `tests/unit/e2e-cobertura-completa.test.ts`: spec nova entra em `SPECS_PARTE_*` ou em `FORA_DO_CI` com motivo.
- `tests/unit/navegacao-completude.test.ts`: as duas telas novas têm porta.
- `tests/unit/mapas-de-arquitetura.test.ts`: o mapa novo tem ≥2 arestas por peça.
- Dicionário i18n completo (pt, en, es) para os textos novos.

## Medição de desempenho (RNF-2), antes de ligar
`EXPLAIN (ANALYZE, BUFFERS)` de `select * from contacts limit 50`, de `crm_leads` do kanban e de `conversations` da caixa, como `agent`, em banco com 200 mil contatos, 100 mil cards e 500 mil mensagens, com o interruptor ligado e desligado. Critério: p95 da lista com o interruptor ligado ≤ 1,5× o desligado e ≤ 300 ms. Resultado entra em `03-testes.md` do PR. Reprovou: não liga.

## Prova pela tela (toca UI)
Ambiente fresco estilo VPS (`docs/testing/user-journey-map.md`), envs opcionais ausentes, dirigindo o browser com Playwright. Evidência em `.superpowers/evidence/`. Jornada nova no mapa de jornadas (`J23`): *admin cria as duas unidades, liga departamentos, funis e pessoas; gerente da Conesul entra e não vê a Montanes; atendente sem acesso vê o funil vazio e, com acesso, vê; número da Montanes recebe mensagem e a conversa aparece só para a Montanes; o card ganho na PI aparece no funil do Jurídico.*

| Spec | Cobre | Registro |
|---|---|---|
| `tests/e2e/unidades-e-acesso.spec.ts` | CA-1, CA-2, CA-3, CA-4, CA-5 pela tela, com os dois navegadores/papéis | `SPECS_PARTE_*` |
| `tests/e2e/numero-e-entrada.spec.ts` | CA-6, CA-7, CA-12 | `SPECS_PARTE_*` |
| `tests/e2e/funil-passa-para-funil.spec.ts` | CA-8, CA-9 | `SPECS_PARTE_*` |
| `tests/e2e/unidades-tempo-real.spec.ts` | o card/contato que sai do alcance some da tela sem recarregar | `FORA_DO_CI` com motivo (mesmo padrão de `expediente-e-setor-tempo-real`) |

## Gates antes de cada PR
- [ ] `pnpm typecheck`
- [ ] `pnpm lint`
- [ ] `pnpm test:unit` (suíte inteira, rodapé conferido contra o `grep`)
- [ ] `pnpm test:db` (todo PR de schema/RLS)
- [ ] `pnpm test:shell` (PR de schema: o kit self-host aplica o baseline)
- [ ] `pnpm release:conferir` (fragmento em `.changes/`)

## Prova de que a chave desligada não muda nada (CA-10) — medida
`tests/invariants/visibilidade-chave-desligada-igual-a-antes.test.ts`. Para 5 papéis (viewer, agent do departamento, agent dono dos
cards, manager, admin) × 3 `visibility_mode` × isolamento por departamento (desligado/ligado) × `unit_access` (ausente/`false`), o
conjunto de ids de contatos, cards, conversas, funis e etapas que a RLS entrega é comparado com o que a `develop` entregava antes
da 0262. A referência é FIXADA no próprio teste (esquema `legacy_ref`: cópia da `fn_can_view_lead` de 2 argumentos e da
`fn_can_view_conversation` da 0257, sobre uma cópia crua das linhas), e não lida das funções sob teste.

- Resultado: 14 testes verdes (12 cenários + controle de que a referência não é vazia + controle negativo de que, com a chave LIGADA, o
  harness enxerga a diferença).
- **Sabotagem:** em `fn_can_view_pipeline` troquei `when not public.fn_unit_access_on(p_org) then true` por `when false then true`
  (a regra nova passa a valer com a chave desligada). Resultado: **12 dos 14 falham** (`viewer · cards: expected [] to deeply equal [4 ids]`);
  só os dois controles passam. Revertido em seguida.
