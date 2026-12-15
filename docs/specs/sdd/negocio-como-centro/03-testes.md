# 03 — Testes

| Requisito | CA | Tipo | Onde | Tarefa | Estado |
|---|---|---|---|---|---|
| RF-3, RF-4, RF-5 | CA-1 | invariante + API | `tests/invariants/negocio-como-centro.test.ts`, `app/api/v1/leads/route.negocio.test.ts` | T2 | pendente |
| RF-6 | CA-2, CA-3 | E2E pela tela | `tests/e2e/negocio-pessoa-e-empresa.spec.ts` (4 casos + só pessoa + só empresa + participantes) | T4 | pendente |
| RF-1 | CA-4 | invariante | `tests/invariants/negocio-como-centro.test.ts` | T1 | pendente |
| RNF-2 | CA-5 | invariante com 2 organizações; **sabotagem: remover a FK composta reprova** | idem | T1 | pendente |
| RNF-1, RF-8 | CA-6, CA-7 | invariante de visibilidade com 2 unidades | `tests/invariants/negocio-como-centro-visibilidade.test.ts` | T1 | pendente |
| RNF-3 | CA-8 | invariante (falha forçada no meio) | `tests/invariants/negocio-como-centro.test.ts` | T2 | pendente |
| RNF-4 | CA-9 | unitário da rota | `app/api/v1/leads/route.negocio.test.ts` | T2 | pendente |
| RF-7 | CA-10 | e2e com receiver HTTP real | `tests/e2e/negocio-captura.spec.ts` | T3 | pendente |
| RF-9 | CA-11 | unitário + invariante | idem | T2 | pendente |
| RF-8 | CA-12 | E2E pela tela | `tests/e2e/negocio-pessoa-e-empresa.spec.ts` | T5 | pendente |

Sabotagens obrigatórias: (1) FK composta removida → CA-5 reprova; (2) `fn_criar_negocio` sem transação → CA-8 reprova;
(3) lista de negócios da empresa lida com cliente administrativo → CA-6 reprova.
E2E em ambiente fresco (baseline pg15, `bootstrap-owner`, `next build` + `next start`, sem envs opcionais), com evidência em
`.superpowers/evidence/`; medidas por `getBoundingClientRect`.
