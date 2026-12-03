# 03 — Testes

| Critério | Prova |
|---|---|
| CA-1 Isolamento ligado: token do setor A não lista nem abre conversa do setor B | teste por ferramenta, com PostgREST real |
| CA-2 Escrita fora do alcance responde como inexistente e **nada muda** | teste por ferramenta de escrita, conferindo o banco |
| CA-3 Isolamento desligado: respostas iguais às de hoje | testes existentes sem mudança |
| CA-4 Token `organizacao` vê tudo; lista vazia vê só sem setor | unit da regra |
| CA-5 `actor:ai_agent` digitado num token HTTP não isenta | unit de `createMcpServer` |
| CA-6 Runtime nativo sem mudança de comportamento | testes do agente + typecheck do campo obrigatório |
| CA-7 Erro ao ler o alcance recusa a chamada | unit com banco falhando |
| CA-8 Criação sem alcance nasce restrita; departamento de outra organização → 422 | unit da rota |
| CA-9 Constraints, cascade e RLS; install e update do baseline | `tests/invariants/`, `pnpm test:db` |
| CA-10 Toda tool do catálogo está classificada | teste que compara `allTools` com a lista |
| CA-11 Criar token pela tela exige escolher o alcance | e2e, **na T7** (depois da T4b); não condiciona ligar o isolamento |

Cada filtro é sabotado uma vez (removido) para ver o teste ficar vermelho.
