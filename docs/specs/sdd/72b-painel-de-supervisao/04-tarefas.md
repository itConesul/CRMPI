# 04 — Tarefas

**Ordem e portão:** **T0 não começa antes da aprovação de schema (Q-7).** Ela está registrada em `05-revisao.md` e na #72 (Opção A, 2026-12-14); falta decidir Q-2 a Q-5, que definem o que a função calcula.
T1 depende da T0; T2 da T1; T3 de todas. Um PR por tarefa, contra a `develop`, na ordem.

| ID | Tarefa | Requisitos | Critérios | Feita |
|---|---|---|---|---|
| T0 | Função `fn_painel_supervisao`: migration, apêndice idempotente no `baseline.sql` (acima do bloco anon), linha no `MANIFEST.md`, trecho em `lib/database.types.ts`, invariante com duas organizações, medição `EXPLAIN` declarada | RF-03 a RF-06, RF-09, RNF-01, RNF-04 | CA-02 a CA-10, CA-14 | [ ] |
| T1 | Rota `GET /api/v1/supervision` (`manager`+), resolvendo `automaticoDaOrg` com a mesma função da rota de contadores | RF-01, RF-03, RNF-02 | CA-01, CA-02 | [ ] |
| T2 | Tela `/app/supervisao`, porta em `catalogo.ts`, Realtime de `conversations` + refetch de 30 s, links para as abas | RF-01, RF-07, RF-08, RF-10, RNF-03 | CA-01, CA-11, CA-13, CA-15 | [ ] |
| T3 | Prova pela tela, sabotagens, mapa vivo em `docs/architecture/`, fragmento `.changes/` (`capacidade_nova`) | todos | CA-01, CA-04, CA-08, CA-11, CA-12, CA-14 | [ ] |

Fragmento em `.changes/` (`capacidade_nova`) na T3. A T0 não leva fragmento: sozinha ela não muda nada visível.

**Bloqueio externo:** o CA-08 em E2E depende do heartbeat (#310) estar na `develop` (design §2, Operadores).
Se não estiver quando a T3 chegar, o CA-08 fica declarado como lacuna, e não como verde.

## Doutrina de PR
- T0 é PR de **schema**: roda `pnpm test:db` localmente antes de abrir (é o único gate que exercita o baseline) e declara no corpo que o CI `invariants` é o juiz.
- Função nova em `public` termina com os **dois** `revoke` (CLAUDE.md, migrations §9).
- Nenhuma tarefa marca o próprio checkbox: só depois do merge na `develop`.
