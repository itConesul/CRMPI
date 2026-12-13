# 04 — Tarefas

Só começa depois que o estado do `README.md` for `aprovada`. **Três PRs, um por tarefa**, na ordem abaixo; cada
um entra sozinho e nenhum depende dos outros.

| # | Tarefa | Cobre | Prova | Feito |
|---|---|---|---|---|
| T1 | Controle Online/Offline no menu do usuário, para `agent+` | RF-01 a RF-05 | CA-01 a CA-04 | [ ] |
| T2 | Espera calculada com cor na lista (`lib/inbox/espera.ts`, `EsperaBadge`, relógio único) | RF-06 a RF-10 | CA-05 a CA-09 | [ ] |
| T3 | Transferir para setor (rota, diálogo, timeline, audit) e prova da transferência para colega | RF-11 a RF-15 | CA-10 a CA-17 | [ ] |

Notas de ordem:
- **T1 primeiro:** é `[P0]` de primeira impressão (o `agent` não consegue entrar no rodízio) e depende do
  heartbeat (#310) estar na `develop`.
- **T2** começa lendo `useConversationsRealtime` (ver "NÃO VERIFICADO" em `02-design.md`).
- **T3** começa lendo `fn_conversation_assign` inteira e `GET /api/v1/departments`. A Q-1 está decidida (função
  atômica, 2026-12-13), então a T3 **abre primeiro a proposta de schema na #68** (assinatura, grants, política) e só
  escreve a migration depois da aprovação do dono. Traz a tripla completa, `test:db` local e `database.types.ts`.

Cada tarefa traz: fragmento `.changes/` (`capacidade_nova`), caso em `docs/testing/user-journey-map.md`, spec
Playwright com evidência, e o mapa vivo quando a peça ganha aresta.
