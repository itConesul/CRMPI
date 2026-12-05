# 03 — Testes e provas

| Critério | Prova | Tipo |
|---|---|---|
| CA-1 | `duas-equipes-nao-se-veem.test.ts` perde os `it.fails` das conversas; `viewer`, dono, `manager` e platform admin | invariante |
| CA-1 | `visibilidade-ts-igual-sql.test.ts` ampliado com setor e interruptor | invariante |
| CA-2 | dois navegadores, Suporte e Comercial (fecha na T8) | e2e |
| CA-3 | casos de escrita do teste de duas equipes; trigger por papel; `fn_conversation_assign` por sessão e por `service_role` | invariante |
| CA-3 | as quatro rotas: quem não vê não lê nem altera | unit por rota |
| CA-4 | um caso por tabela e por direção, inclusive as de `02-design.md` §4 que o teste de duas equipes ainda não cobre; linha sem conversa | invariante |
| CA-4 | filtro da resposta a caso em Postgres real (pendência do CA-2 da T3.5) | invariante, já existe |
| CA-5 | matriz de leitura de `conversations` e `messages` igual antes e depois, interruptor desligado | invariante |
| CA-6 | catálogo (`pg_depend` e `pg_proc.prosrc`) sem chamada de 2 argumentos; um caso por chamador; install + update duas vezes com dados | invariante |
| RNF-2 | `explain` com volume, registrado em `02-design.md` | medição |
| CA-7 | `ai/inbox` com avisos visíveis e invisíveis intercalados e `limit` menor que o total: a página vem cheia só de visíveis e o `open_count` não conta os outros; sabotagem com pós-filtro fica vermelha. Cumpre a pendência da CA-4 da T3.4 | unit com cliente falso (`lib/visibilidade/paginacao.test.ts`, a criar) + invariante |
| CA-8 | `agent` para fora do setor: recusado pela função, por `update` e por `insert`, sem mudar o dono; controles que passam: mesmo setor, destino `manager`, conversa sem setor, interruptor desligado, liberar, `manager` e `service_role`; matriz igual à de `decidirTransferenciaEntreSetores` | invariante |

Cada policy nova é sabotada uma vez, para ver o teste ficar vermelho. Gates: `typecheck`, `lint`, `test:unit` inteiro,
`test:db`, `release:conferir`.
