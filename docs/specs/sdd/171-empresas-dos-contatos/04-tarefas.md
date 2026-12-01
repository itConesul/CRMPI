# 04 — Tarefas

Só começam com o estado `aprovada` e a spec mergeada na `develop`. TDD em cada uma.

| # | Tarefa | Cobre | Prova | Feito |
|---|---|---|---|---|
| T0 | Medir os NÃO VERIFICADOS de `02-design.md` §1 e registrar | Q1, Q3 | saída colada no design | [ ] |
| T1 | Validador de CNPJ, com a regra conferida na publicação da Receita | RF-5 | CA-2 | [ ] |
| T2 | Migration, apêndice do baseline, MANIFEST e tipos: tabela, coluna, FK composta, índices, RLS, gatilhos; mescla e anonimização | RF-2, RF-6, RNF-1, RNF-2 | `pnpm test:db` (CA-2 a CA-5, Q1, Q2) | [ ] |
| T3 | Rotas de empresas e `company_id` nos contatos, com audit | RF-1, RF-2, RF-6 | CA-2, CA-3, CA-5 | [ ] |
| T4 | Telas de lista e da empresa, item de navegação, textos | RF-3, RF-4 | CA-1 | [ ] |
| T5 | Campo "Empresa" nos diálogos e na página do contato | RF-4 | CA-1 | [ ] |
| T6 | Zona de perigo e exportação LGPD (vai no primeiro PR, junto da tabela) | Q3 | testes de Q3 e LGPD em `03-testes.md` | [ ] |
| T8 | Aviso da Q7: migration própria (`kind` e gatilho), `InboxKind`, textos e destino em `lib/ai/inbox-destino.ts` (depois da T4) | Q7 | testes de Q7 em `03-testes.md` | [ ] |
| T7 | E2E pela tela, mapa de jornadas, mapa de arquitetura, fragmento em `.changes/` | RF-4 | CA-1 | [ ] |

**Entrega sugerida em dois PRs:** (1) T0 a T3 e T6; (2) T4, T5, T8 e T7. No primeiro não há tela nova
nem aviso da Q7.
