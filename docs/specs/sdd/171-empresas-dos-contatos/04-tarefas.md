# 04 — Tarefas

Só começam com o estado `aprovada` e a spec mergeada na `develop`. TDD em cada uma.

| # | Tarefa | Cobre | Prova | Feito |
|---|---|---|---|---|
| T0 | Medir os NÃO VERIFICADOS de `02-design.md` §1 e registrar | Q1, Q3 | saída colada no design | [x] |
| T1 | Validador de CNPJ, com a regra conferida na publicação da Receita | RF-5 | CA-2 | [x] |
| T2 | Migration, apêndice do baseline, MANIFEST e tipos: tabela, coluna, FK composta, índices, RLS, gatilhos; mescla e anonimização | RF-2, RF-6, RNF-1, RNF-2 | `pnpm test:db` (CA-2 a CA-5, Q1, Q2) | [x] |
| T3 | Rotas de empresas e `company_id` nos contatos, com audit | RF-1, RF-2, RF-6 | CA-2, CA-3, CA-5 | [x] |
| T4 | Telas de lista e da empresa (com endereço e inscrições), item de navegação, textos | RF-3, RF-4, RF-7, RF-8 | CA-1, CA-6 | [x] |
| T5 | Campo "Empresa" e bloco "Endereço" nos diálogos e na página do contato | RF-4, RF-7 | CA-1, CA-6 | [x] |
| T6 | Zona de perigo e exportação LGPD (vai no primeiro PR, junto da tabela) | Q3 | testes de Q3 e LGPD em `03-testes.md` | [x] |
| T9 | Medir os NÃO VERIFICADOS do endereço, em `02-design.md` §1: como o gatilho de anonimização zera colunas do contato e se a rota e o `redact-cascade` passam por ele; quem lê `contacts` por lista fixa de colunas | RF-7 | saída colada no design | [x] |
| T10 | **Migration `0248`** (nova; a `0247` já foi aplicada e não se edita), apêndice idempotente no baseline, MANIFEST e tipos: colunas de endereço em `crm_companies` e em `contacts`, inscrições em `crm_companies`; o gatilho de anonimização, **único ponto**, passa a zerar o endereço do contato; a mescla herda o endereço pela regra da Q9 (tudo ou nada) | RF-7, RF-8 | `pnpm test:db` (CA-7, Q9) | [x] |
| T11 | Campos de endereço e inscrições no Zod, com o limite por campo de `02-design.md` §2.2, em `SELECT_COLS` e nos tipos, e nas rotas de empresas e contatos | RF-7, RF-8 | CA-6, CA-8 | [x] |
| T12 | Exportação LGPD e zona de perigo com endereço e inscrições | Q3, RF-7 | testes de Q3 e LGPD em `03-testes.md` | [x] |
| T8 | Aviso da Q7: migration própria (`kind` e gatilho), `InboxKind`, textos e destino em `lib/ai/inbox-destino.ts` (depois da T4) | Q7 | testes de Q7 em `03-testes.md` | [x] |
| T7 | E2E pela tela, mapa de jornadas, mapa de arquitetura, fragmento em `.changes/` | RF-4 | CA-1 | [x] |

**Entrega em três PRs:** (1) T0 a T3 e T6, já na `develop` (#182); (2) T9 a T12, a `0248` do endereço e das inscrições, só API e LGPD; (3) T4, T5, T8 e T7: telas, campo no contato, a `0249` do aviso, e2e e mapas. No primeiro não há tela nova
nem aviso da Q7.
