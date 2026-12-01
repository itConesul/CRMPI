# 04 — Tarefas

Só começam com o estado `aprovada` e a spec mergeada na `develop`. TDD em cada uma.

| # | Tarefa | Cobre | Prova | Feito |
|---|---|---|---|---|
| T0 | Medir os NÃO VERIFICADOS de `02-design.md` §1 e registrar (inclui como a anonimização zera colunas e quem lê `contacts` por lista fixa) | Q1, Q3, RF-7 | saída colada no design | [ ] |
| T1 | Validador de CNPJ, com a regra conferida na publicação da Receita | RF-5 | CA-2 | [ ] |
| T2 | Migration, apêndice do baseline, MANIFEST e tipos: tabela, colunas de empresa e de endereço, FK composta, índices, RLS, gatilhos; mescla e anonimização (inclui o endereço) | RF-2, RF-6, RF-7, RF-8, RNF-1, RNF-2 | `pnpm test:db` (CA-2 a CA-5, CA-7, Q1, Q2, Q9) | [ ] |
| T3 | Rotas de empresas e `company_id` nos contatos, com audit; campos de endereço e inscrições no Zod, em `SELECT_COLS` e nos tipos | RF-1, RF-2, RF-6, RF-7, RF-8 | CA-2, CA-3, CA-5, CA-6, CA-8 | [ ] |
| T4 | Telas de lista e da empresa (com endereço e inscrições), item de navegação, textos | RF-3, RF-4, RF-7, RF-8 | CA-1, CA-6 | [ ] |
| T5 | Campo "Empresa" e bloco "Endereço" nos diálogos e na página do contato | RF-4, RF-7 | CA-1, CA-6 | [ ] |
| T6 | Zona de perigo e exportação LGPD, com endereço e inscrições (vai no primeiro PR, junto da tabela) | Q3, RF-7 | testes de Q3 e LGPD em `03-testes.md` | [ ] |
| T8 | Aviso da Q7: migration própria (`kind` e gatilho), `InboxKind`, textos e destino em `lib/ai/inbox-destino.ts` (depois da T4) | Q7 | testes de Q7 em `03-testes.md` | [ ] |
| T7 | E2E pela tela, mapa de jornadas, mapa de arquitetura, fragmento em `.changes/` | RF-4 | CA-1 | [ ] |

**Entrega sugerida em dois PRs:** (1) T0 a T3 e T6; (2) T4, T5, T8 e T7. No primeiro não há tela nova
nem aviso da Q7.
