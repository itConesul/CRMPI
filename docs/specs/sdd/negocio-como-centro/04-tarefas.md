# 04 — Tarefas

Só começam depois que o estado do `README.md` for `aprovada`. Um PR por tarefa, contra a `develop`.

| # | Tarefa | Cobre | Prova | Feito |
|---|---|---|---|---|
| T1 | Schema: `crm_leads.company_id`, `crm_lead_participants`, RLS, backfill, tripla completa, `database.types.ts`, invariantes de isolamento e de visibilidade | RF-1, RF-2, RNF-1, RNF-2 | CA-4 a CA-7 | [ ] |
| T2 | `fn_criar_negocio`, `resolver-identidade`, `resolver-empresa`, `POST /contacts/resolve`, `POST /leads` novo e rotas de participantes, com audit e evento | RF-3 a RF-6, RF-9, RNF-3, RNF-4 | CA-1, CA-8, CA-9, CA-11 | [ ] |
| T3 | Captura por webhook cria negócio novo pela mesma função (lê antes o ponto atual da captura) | RF-7 | CA-10 | [ ] |
| T4 | Tela de criação: pessoa, empresa, participantes, os quatro casos | RF-4 a RF-6 | CA-2, CA-3 | [ ] |
| T5 | Detalhe do negócio e fichas do contato e da empresa com a lista de negócios; mapa vivo; mapa de jornadas | RF-8 | CA-12 | [ ] |

Cada PR traz o fragmento `.changes/` (`capacidade_nova`; a T1 também diz que o backfill roda), o Living System Checklist
com o artefato real e `pnpm test:db` verde. A T1 é a única que toca a RLS: roda `test:db` localmente antes do PR.
