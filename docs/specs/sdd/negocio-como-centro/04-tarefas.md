# 04 — Tarefas

Só começam depois que o estado do `README.md` for `aprovada`. Um PR por tarefa, contra a `develop`.

| # | Tarefa | Cobre | Prova | Feito |
|---|---|---|---|---|
| T1 | Schema: `crm_leads.company_id`, `crm_lead_participants`, RLS, backfill, tripla completa, `database.types.ts`, invariantes de isolamento e de visibilidade | RF-1, RF-2, RNF-1, RNF-2 | CA-4 a CA-7 | [ ] |
| T2a | `resolver-identidade` (`lib/contacts/`), `resolver-empresa` (`lib/companies/`) e `POST /contacts/resolve`: só leitura, sem audit | RF-4, RF-5, RNF-1 | CA-6 (parte) | [ ] |
| T2b | `fn_criar_negocio` (migration 0270), `POST /leads` ampliado, rotas de participantes e `PATCH` de `company_id`, com audit e evento; corrida de CPF (23505 devolve a pessoa existente; fora do alcance é 409 `contact_exists_out_of_scope`); nenhum CPF em claro em log, audit, evento ou erro | RF-3, RF-6, RF-9, RNF-3, RNF-4 | CA-1, CA-8, CA-9, CA-11 | [ ] |
| T3 | Captura por webhook cria negócio novo pela mesma função (lê antes o ponto atual da captura). **Critério do formulário de cadastro (CA-9 na tela):** o botão de enviar fica desabilitado enquanto o envio está em andamento, e a `Idempotency-Key` é gerada UMA vez por formulário aberto (não por clique): um duplo clique ou um retry reenvia a mesma chave e cai no mesmo negócio. Provar pela tela, com duplo clique real, que só um negócio nasce. A janela concorrente do servidor é a issue #321 | RF-7 | CA-10, CA-9 | [ ] |
| T4 | Tela de criação: pessoa, empresa, participantes, os quatro casos | RF-4 a RF-6 | CA-2, CA-3 | [ ] |
| T5 | Detalhe do negócio e fichas do contato e da empresa com a lista de negócios; mapa vivo; mapa de jornadas | RF-8 | CA-12 | [ ] |

Cada PR traz o fragmento `.changes/` (`capacidade_nova`; a T1 também diz que o backfill roda), o Living System Checklist
com o artefato real e `pnpm test:db` verde. A T1 é a única que toca a RLS: roda `test:db` localmente antes do PR.
