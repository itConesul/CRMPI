# 03 — Testes

| Critério | Prova |
|---|---|
| CA-1 Isolamento ligado: token do setor A não lista nem abre conversa do setor B | `e2e` (Supabase local), um caso por ferramenta |
| CA-2 Escrita fora do alcance responde como inexistente e **nada muda** | `e2e` (Supabase local), um caso por ferramenta de escrita, conferindo o banco |
| CA-3 Isolamento desligado: respostas iguais às de hoje | testes existentes sem mudança |
| CA-4 Token `organizacao` vê tudo; lista vazia vê só sem setor | unit da regra |
| CA-5 `actor:ai_agent` digitado num token HTTP não isenta | unit de `createMcpServer` |
| CA-6 Runtime nativo sem mudança de comportamento | testes do agente + typecheck do campo obrigatório |
| CA-7 Erro ao ler o alcance recusa a chamada | unit com banco falhando |
| CA-8 Criação sem alcance nasce restrita; departamento de outra organização → 422 | unit da rota |
| CA-9 Constraints, cascade e RLS; `authenticated` não escreve `department_scope` nem vínculo, mas segue criando e revogando token; `anon` e `authenticated` não executam a função; função não deixa token pela metade; install e update do baseline | `tests/invariants/`, `pnpm test:db` |
| CA-10 Toda tool do catálogo está classificada | teste que compara `allTools` com a lista |
| CA-11 Criar token pela tela exige escolher o alcance | e2e, **na T7** (depois da T4b); não condiciona ligar o isolamento |

**CA-1 e CA-2** precisam de PostgREST, que o `test:db` não tem (sobe só o Postgres). A prova é uma spec em `tests/e2e/`,
sem navegador: chama `/api/mcp` com token real contra o Supabase local do job `e2e`, entra numa `SPECS_PARTE_*` de
`.github/workflows/e2e.yml` e liga o isolamento só na organização semeada por ela.

Cada filtro é sabotado uma vez (removido) para ver o teste ficar vermelho.
