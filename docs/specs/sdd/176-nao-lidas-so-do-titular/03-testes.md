# 03 — Testes e provas

| Critério | Prova | Arquivo |
|---|---|---|
| CA-1, CA-2, RF-3 | Outra pessoa, token e IA mantêm; titular e sem titular zeram; transferência durante o envio mantém | `tests/unit/inbox-unread-send.test.ts` |
| CA-3 | Os recálculos do baseline não reescrevem conversa com titular | `tests/invariants/resposta-alheia-mantem-nao-lidas.test.ts` |
| CA-4 | Eco em andamento não carimba; digitação no celular carimba | `tests/unit/eco-do-envio-nao-silencia-o-bot.test.ts` |
| CA-5 | Recibo com aprovador que não é o titular mantém; titular e sem titular zeram | `tests/invariants/resposta-alheia-mantem-nao-lidas.test.ts` |

## Lacuna declarada
Sem prova pela tela (DoD 12): o envio real depende de um canal conectado, que não montei. J24.5 registra
o caso como não provado em `docs/testing/user-journey-map.md`.

## Gates
`pnpm typecheck`, `pnpm lint`, `pnpm test:unit`, `pnpm test:db`, `pnpm release:conferir`.
