# 03 — Testes e provas

## Matriz de rastreabilidade
Nenhum teste existe ainda: a spec está em rascunho. Os nomes abaixo são o **plano**; o arquivo e o nome do caso
são confirmados na implementação.

| Requisito | Critério | Nível | Teste (arquivo::nome) | Parte | Evidência (comando) | Status |
|---|---|---|---|---|---|---|
| RF-01 | CA-01 | unitário | `app/api/v1/supervision/route.test.ts::manager lê os quatro números e a tabela…` e `::agent leva o 403 do requireRole…` | T1 | `pnpm exec vitest run app/api/v1/supervision/route.test.ts` | pendente |
| RF-03 | CA-02 (lado da rota) | unitário | `app/api/v1/supervision/route.test.ts::automaticoDaOrg=… => p_fila_inclui_automatico=…` (os três estados) | T1 | idem | pendente |
| RNF-05 | risco 4 | unitário | `app/api/v1/supervision/route.test.ts::statement_timeout (57014) vira erro explicado…` | T1 | idem | pendente |
| RF-01 | CA-01 | E2E | `tests/e2e/painel-de-supervisao.spec.ts::CA-01` | T3 | `playwright test tests/e2e/painel-de-supervisao.spec.ts` | pendente |
| RF-03 | CA-02 | integração | `tests/invariants/painel-supervisao.test.ts::Na fila bate com o contador da Fila` | T0 | `bash scripts/test-db.sh tests/invariants/painel-supervisao.test.ts` | pendente |
| RF-03 | CA-03 | integração | `tests/invariants/painel-supervisao.test.ts::finalizada com dono não é Em atendimento` | T0 | idem | pendente |
| RF-04 | CA-04 | E2E | `tests/e2e/painel-de-supervisao.spec.ts::CA-04` | T3 | `playwright test tests/e2e/painel-de-supervisao.spec.ts` | pendente |
| RF-04 | CA-04 | integração | `tests/invariants/painel-supervisao.test.ts::finalizados hoje respeita o fuso da organização` | T0 | idem | pendente |
| RF-05 | CA-05 | integração | `tests/invariants/painel-supervisao.test.ts::TME de 360 s; robô não conta; sem resposta fica fora` | T0 | idem | pendente |
| RF-05 | CA-06 | integração | `tests/invariants/painel-supervisao.test.ts::sessão nova tem TME próprio` | T0 | idem | pendente |
| RF-06 | CA-07 | integração | `tests/invariants/painel-supervisao.test.ts::TME vai para quem mandou a primeira resposta` | T0 | idem | pendente |
| RF-06 | CA-08 | integração + E2E | `tests/invariants/painel-supervisao.test.ts::online e chats abertos`; E2E `CA-08` | T0, T3 | idem; `playwright test …` | pendente |
| RF-09 | CA-09 | invariante | `tests/invariants/painel-supervisao.test.ts::isolamento entre duas organizações` e `::anon é negada` | T0 | idem | pendente |
| RF-09 | CA-10 | invariante | `tests/invariants/painel-supervisao.test.ts::gerente restrito ao setor` | T0 | idem | pendente |
| RF-08 | CA-11 (5 s, Realtime) | E2E, **fora do CI** | `tests/e2e/painel-de-supervisao-tempo-real.spec.ts::CA-11` (em `FORA_DO_CI`, como `inbox-tempo-real`) | T3 | `playwright test tests/e2e/painel-de-supervisao-tempo-real.spec.ts` | pendente |
| RF-08 | CA-11 (30 s, releitura) | E2E | `tests/e2e/painel-de-supervisao.spec.ts::CA-04 e CA-08…` (finalizar e Offline aparecem sem recarregar, em até 35 s) | T3 | `playwright test tests/e2e/painel-de-supervisao.spec.ts` | pendente |
| RNF-03 | CA-12 | E2E (medição) | `tests/e2e/painel-de-supervisao.spec.ts::CA-12` | T3 | `playwright test …` | pendente |
| RF-10 | CA-13 | unitário | `tests/unit/navegacao-completude.test.ts` (existe) | T2 | `pnpm exec vitest run tests/unit/navegacao-completude.test.ts` | pendente |
| RNF-04 | CA-14 | integração + E2E | `tests/invariants/painel-supervisao.test.ts::organização vazia`; E2E `CA-14` | T0, T3 | idem | pendente |
| RF-07 | CA-15 | unitário | `app/app/supervisao/_painel.test.tsx::mostra os quatro números e cada contador leva à aba dele` | T2 | `pnpm exec vitest run app/app/supervisao` | pendente |
| RNF-04 | CA-14 (tela) | unitário | `app/app/supervisao/_painel.test.tsx::organização vazia…` | T2 | idem | pendente |
| RNF-05 | risco 4 (tela) | unitário | `app/app/supervisao/_painel.test.tsx::acima do limite: mostra o motivo da rota, nenhum número, e chama a rota UMA vez` | T2 | idem | pendente |

## Como cada prova é feita (e como ela é sabotada)
**Regra desta spec:** toda prova nova é **sabotada uma vez** antes de ser dada como válida, e o resultado
entra no PR. Prova que passa com a função quebrada não prova nada.

| Critério | Sabotagem que tem de reprovar |
|---|---|
| CA-02 | Trocar o critério da Fila na função por `status in ('open','pending')`. |
| CA-02 (rota) | Passar `p_fila_inclui_automatico: automaticoDaOrg ?? false` em vez de derivar de `comandosDaFila`. **Feita na T1: 3 de 9 casos reprovaram.** |
| risco 4 (rota) | Desligar o ramo do `57014`. **Feita na T1: 1 de 9 reprovou** (o timeout virou `500 internal_error`). Voltar o status para `503`: **feita na T2, 1 de 9 reprovou.** |
| CA-15 | Trocar o destino de "Em atendimento" para `?filter=mine`. **Feita na T2: 1 de 5 reprovou.** |
| risco 4 (tela) | Tirar o `retry: false` do hook. **Feita na T2: 2 de 5 reprovaram** (o erro de volume chamou a rota mais de uma vez). |
| CA-11 (E2E) | Desligar a assinatura de `conversations` no hook (`enabled: false`). **Feita na T3: reprovou** (o número ficou em 0 depois de 5 s). |
| CA-12 (nome no cartão) | Voltar o cartão do celular ao layout lado a lado com `truncate`. **Feita na T3: reprovou** (o nome pede 169 px, a caixa dá 117). |
| CA-03 | Tirar o filtro de status terminal de "Em atendimento". |
| CA-04 | Trocar `date_trunc('day', now() at time zone o.timezone)` por `date_trunc('day', now())`. **Roda com o relógio do banco entre 00h e 03h UTC** (fuso de São Paulo), senão os dois dias coincidem e a sabotagem não aparece; é a mesma janela que já derrubou `agenda` (#314). |
| CA-05 | Contar mensagem do robô (`sent_by_user_id is null`) como resposta. |
| CA-06 | Remover o limite superior da janela (a abertura da sessão seguinte). |
| CA-07 | Atribuir o TME a `conversations.assigned_to_user_id` em vez de `sent_by_user_id` da primeira resposta. |
| CA-09 | Remover o `p_org` do filtro; e, separado, conceder `execute` a `anon`. |
| CA-10 | Trocar a função para `security definer`. |
| CA-11 | Desligar a assinatura de `conversations` (o E2E tem de perceber que só o refetch de 30 s atualiza). |

## Prova pela tela (doutrina de QA Visual)
Obrigatória, em ambiente fresco estilo VPS: banco do `baseline.sql` + `bootstrap-owner`, build de produção,
sem `RESEND_API_KEY`, sem Redis, sem WAHA. Cenários: **instalação sem conversa** (CA-14), gerente com atendente
finalizando uma conversa (CA-04), troca de Online/Offline (CA-08), 390×844 (CA-12).
Capturas em `.superpowers/evidence/painel-de-supervisao/`. Medidas por `getBoundingClientRect` e
`getComputedStyle`, nunca a olho.

**Armadilha conhecida do helper de login (medida em 2026-12-14):** logins de admin em sequência na mesma
janela TOTP de 30 s derrubam o terceiro teste (`mfa_verification_failed`). Os E2E desta spec usam `manager`
(sem TOTP) para o gerente, ou espaçam o login do admin.

## O que esta spec NÃO vai provar
- Volume real (milhares de conversas): só a medição de `EXPLAIN` da T0, em massa sintética declarada como tal.
- WhatsApp de verdade: o painel só lê o que o resto do sistema já gravou.
