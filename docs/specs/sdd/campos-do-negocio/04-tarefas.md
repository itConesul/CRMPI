# 04 — Tarefas

Só começam depois que o estado do `README.md` for `aprovada` e depois que a Frente 8 estiver com o PR aberto e verde. Um PR por tarefa.

| # | Tarefa | Cobre | Prova | Feito |
|---|---|---|---|---|
| T1 | Medir o vocabulário de `source`; schema das 9 colunas, `CHECK` de `person_type`, `check` do indicador, índices, tripla completa, invariantes, `database.types.ts` | RF-1, RNF-1, RNF-2 | CA-3, CA-9 | [ ] |
| T2 | Zod em `POST/PATCH /leads`, resposta, filtros da lista dentro da visibilidade, MCP, vocabulário (`settings.lead_vocabularies` + rota de edição + audit) | RF-3, RF-6, RNF-3 | CA-6, CA-7, CA-10 | [ ] |
| T3 | Captura (`FieldMap` + UTM + URL) e import; RD Station só após a amostra real (D7) | RF-5, RF-7, RF-8 | CA-4, CA-5, CA-8 | [ ] |
| T4 | Telas: criação, "Detalhes", filtros da lista e tela de listas em Configurações; medidas por `getBoundingClientRect` | RF-1, RF-2, RF-3 | CA-1, CA-2 | [ ] |

Cada PR traz o fragmento `.changes/`, o Living System Checklist com o artefato real e `test:db` verde (T1).
O backlog (atividades configuráveis, produtos, probabilidade, "visível para", N00–N34, Paralegal-*) fica em `docs/testing/user-journey-map.md`.
