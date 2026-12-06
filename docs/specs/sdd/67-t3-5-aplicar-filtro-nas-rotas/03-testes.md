# 03 — Testes e provas

## Matriz de aceite
| Critério | Prova | Tipo | Arquivo / comando | Evidência |
|---|---|---|---|---|
| CA-1 | Para **cada rota do grupo D** (`ai/cases/[id]/reply`; `ai/inbox` espera a T4b, Q-2): `agent` em `own`, que não é dono, **não** recebe a conversa; o dono recebe; `manager` recebe tudo | unit da rota, cliente falso | `app/api/v1/<rota>/route.test.ts` (a criar ou ampliar, um por rota) | #213: `ai/cases/[id]/reply/route.test.ts`, 7 de 7; sabotagem (tirar o filtro) reprova 3 |
| CA-2 | Mesmo cenário contra **Postgres real**: o conjunto devolvido pela consulta filtrada é igual ao que a RLS entrega com JWT de gente | invariante | `tests/invariants/rotas-de-pessoa-visibilidade.test.ts` (a criar) | #213, **só da rota migrada**: `tests/invariants/ai-cases-reply-visibilidade.test.ts`, 11 de 11, sabotagem `or true` reprova 9. O arquivo previsto aqui não foi criado; ver `05-revisao.md` |
| CA-3 | `meta.total` e `has_more` contam **só o visível**: 5 conversas, 2 visíveis, `limit=1` → `total=2`, `has_more=true` | unit | teste da rota | Não se aplica à rota migrada (POST de item único); `ai/inbox` GET espera a T4b |
| CA-4 | Rota migrada **não** está na lista `pessoa` da varredura da T3.4, e o teto é o valor novo | unit (varredura) | teste da varredura (da T3.4) | #213, #217, #222: `visibilidade-varredura.test.ts`, teto `pessoa` 14 → 13 → 5 → 4 |
| CA-5 | Falha ao carregar o ator → resposta de erro, **nunca** lista sem filtro | unit | teste da rota | #213: mesmo `route.test.ts`; sabotagem (falha de carga vira regra `tudo`) reprova 2 |
| CA-6 | Rota **não** migrada continua devolvendo o mesmo que antes (`manager`+, e rotas de escrita): resposta idêntica | unit de regressão | testes existentes das rotas, **sem mudança** | Medido nos diffs dos merges #213, #217 e #222: nenhuma asserção existente foi removida ou alterada. A única linha removida em arquivo de teste é o `vi.mock` de `ai/evolution/route.test.ts` (#217), ampliado para contar quantas vezes o client admin é criado. CI verde nos três |
| CA-7 | Grupos A e B: a propriedade que sustenta a classificação (sessão lida **antes** do admin; papel mínimo `manager`/`admin`) **e** as chamadas admin do arquivo são as medidas na T0 (uma chamada admin nova reprova) | unit | teste da rota + teste da varredura | #217 (8 rotas) e #222 (`channel-sessions/[id]`, Q-6): teste da rota + varredura; sabotagens: papel `manager` no lugar de `admin`, gate incondicional, sem `allowPlatformAdmin` |

Tipos: `unit` (`pnpm test:unit`, **sem caminho**) · `invariante` (`pnpm test:db`).

## O que esta spec NÃO prova
- **Isolamento por setor ligado:** o interruptor fica desligado até a T4b; a prova de duas equipes é a T3.7.
- **Que nenhuma rota de pessoa ficou de fora:** quem prova é a varredura da T3.4, que só acusa o que o AST resolve. Client por
  parâmetro continua `indeterminado` e só sai com classificação.
- **Desempenho com volume** do filtro por recurso embutido (R-5 da T3.4).
- **Entrega ao aparelho / tempo real:** fora.

## Sabotagem (o teste vigia?)
- CA-1: remover o filtro da rota → o `agent` de outro setor passa a ver a linha e o teste reprova.
- CA-3: filtrar em TypeScript depois do `select` → `total` conta 5 e o teste reprova.
- CA-4: reinserir a rota na lista sem subir o teto → a varredura reprova; subir o teto sem reduzir a lista → idem.
- CA-5: trocar o `throw` do ator por ator `sistema` → o teste reprova.
- CA-7: inverter a ordem (admin antes da sessão) ou baixar o papel mínimo de `manager` para `agent` → o teste reprova.

## Gates antes do PR de código
- [ ] `pnpm typecheck` · [ ] `pnpm lint`
- [ ] Prova local só do que mudou: `typecheck`, `eslint` nos arquivos tocados, a varredura da T3.4 e os testes das rotas tocadas. `test:unit` completo e `test:db` ficam com o CI, declarado no corpo do PR (método de 02/12)
- [ ] `pnpm release:conferir` (fragmento `.changes/` com o efeito: `agent` em `own` vê menos nas rotas listadas)
