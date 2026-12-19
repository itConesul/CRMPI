# 04 — Tarefas

Só começa depois que o estado do `README.md` for `aprovada`. **Três PRs, um por tarefa**, na ordem abaixo; cada
um entra sozinho e nenhum depende dos outros.

| # | Tarefa | Cobre | Prova | Feito |
|---|---|---|---|---|
| T1 | Controle Online/Offline no menu do usuário, para `agent+` | RF-01 a RF-05 | CA-01 a CA-04 | [ ] |
| T2 | Espera calculada com cor na lista, contada só no expediente da organização, com o tempo corrido ao lado (`lib/inbox/espera.ts`, minutos de expediente em `lib/expediente/`, `EsperaBadge`, relógio único) | RF-06 a RF-10 | CA-05 a CA-09 | [ ] |
| T3 | Transferir para setor (rota, diálogo, timeline, audit), **nota obrigatória** também para colega, alcance por unidade e aviso de saída da vista | RF-11 a RF-15, RF-17 | CA-10 a CA-20 | [ ] |

Notas de ordem:
- **T1 primeiro:** é `[P0]` de primeira impressão (o `agent` não consegue entrar no rodízio) e depende do
  heartbeat (#310) estar na `develop`.
- **T2** começa lendo `useConversationsRealtime` e descobrindo por onde o expediente da organização chega à lista
  (ver "NÃO VERIFICADO" em `02-design.md`).
- **T3** começa lendo `fn_conversation_assign` inteira e `GET /api/v1/departments`. Antes de mudar a nota para obrigatória, ela repete na `develop` a lista de chamadores de `01-requisitos.md` (Riscos)
  e prova com teste de rota o 422 sem `reason`, por sessão e por token (CA-21). Traz o fragmento `.changes/` `exige_acao`
  e resolve a Q-7. A Q-1 está decidida (função
  atômica, 2026-12-13), então a T3 **abre primeiro a proposta de schema na #68** (assinatura, grants, política) e só
  escreve a migration depois da aprovação do dono. Traz a tripla completa, `test:db` local e `database.types.ts`.

A T3 também altera a DT-02 em `docs/produto/decisoes-transversais.md` (se ainda não alterada por outro PR) e fica
sujeita à Q-6.

Cada tarefa traz: fragmento `.changes/` (`capacidade_nova`), caso em `docs/testing/user-journey-map.md`, spec
Playwright com evidência, e o mapa vivo quando a peça ganha aresta.
