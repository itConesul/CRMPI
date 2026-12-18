# 04 — Tarefas

**Ordem e portão:** a aprovação de schema (Q-7) foi dada pelo dono do produto em 2026-12-14 (Opção A) e Q-1 a Q-8 estão decididas, tudo em `05-revisao.md` e na [#72](https://github.com/itConesul/CRMPI/issues/72#issuecomment-7704442558). **T0 está liberada.** Exigências dela, ditas pelo dono: `search_path` fixo; `revoke execute ... from public, anon`; migration + apêndice no `baseline.sql` + MANIFEST; índice que o `EXPLAIN` pedir volta à #72 como adendo, com nova aprovação.
T1 depende da T0; T2 da T1; T3 de todas. Um PR por tarefa, contra a `develop`, na ordem.

| ID | Tarefa | Requisitos | Critérios | Feita |
|---|---|---|---|---|
| T0 | Função `fn_painel_supervisao`: migration, apêndice idempotente no `baseline.sql` (acima do bloco anon), linha no `MANIFEST.md`, trecho em `lib/database.types.ts`, invariante com duas organizações, medição `EXPLAIN` declarada | RF-03 a RF-06, RF-09, RNF-01, RNF-04 | CA-02 a CA-10, CA-14 | [x] |
| T1 | Rota `GET /api/v1/supervision` (`manager`+), resolvendo `automaticoDaOrg` com a mesma função da rota de contadores; **timeout da leitura vira erro explicado, nunca número parcial** (`05-revisao.md`, risco 4) | RF-01, RF-03, RNF-02 | CA-01, CA-02 | [x] (#345; o status do erro de volume passou de `503` para `422` na T2) |
| T2 | Tela `/app/supervisao`, porta em `catalogo.ts`, Realtime de `conversations` + refetch de 30 s, links para as abas | RF-01, RF-07, RF-08, RF-10, RNF-03 | CA-01, CA-11, CA-13, CA-15 | [x] (#346) |
| T3 | Prova pela tela, sabotagens, mapa vivo em `docs/architecture/`, fragmento `.changes/` (`capacidade_nova`) | todos | CA-01, CA-04, CA-08, CA-11, CA-12, CA-14 | [x] (#347) |

Fragmento em `.changes/` (`capacidade_nova`) na T3. A T0 não leva fragmento: sozinha ela não muda nada visível.

**Bloqueio externo (resolvido):** o CA-08 em E2E dependia do heartbeat (#310) estar na `develop` (design §2,
Operadores). O #310 entrou antes da T3, e o CA-08 roda em `tests/e2e/painel-de-supervisao.spec.ts`.

## Doutrina de PR
- T0 é PR de **schema**: roda `pnpm test:db` localmente antes de abrir (é o único gate que exercita o baseline) e declara no corpo que o CI `invariants` é o juiz.
- Função nova em `public` termina com os **dois** `revoke` (CLAUDE.md, migrations §9).
- Nenhuma tarefa marca o próprio checkbox: só depois do merge na `develop`.
