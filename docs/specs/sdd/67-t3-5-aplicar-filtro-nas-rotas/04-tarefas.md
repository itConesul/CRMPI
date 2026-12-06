# 04 — Tarefas

**Só começam depois que o estado do `README.md` for `aprovada`.**

## Pré-requisitos (todos cumpridos em 2026-12-02)
1. **T3.4 em código na `develop`** (#160): `lib/visibilidade/`, a varredura e a lista de exceções.
2. **Correção do push** (#120): Fase A (#189), Fase B (#191), e2e com receiver HTTPS (#199).
3. **T3.3 na `develop`** (#170, #180); a T3.3b banco (#201) e código (#203, em revisão). Nenhuma tarefa abaixo depende do #203.

| # | Tarefa | Cobre | Prova | Feito |
|---|---|---|---|---|
| T0 | **Classificar por chamada**: rodar o analisador da T3.4 sobre a árvore real e colar a lista das rotas `pessoa` que **leem** com admin. Confirmar ou corrigir o quadro de `02-design.md` §2 (os NÃO VERIFICADOS (a), (b), (c) e (e)). Resultado em `05-revisao.md` | RF-1, RF-7 | lista colada | [x] |
| T1 | Registrar "já protegida pela sessão" / "só manager+": **categoria nova e permanente** em `excecoes.ts`, com motivo obrigatório, sem teto e com as chamadas admin do arquivo fixas (a T0 mediu que não existe hoje). **Depende da Q-1** | RF-7 | teste da varredura | [x] |
| T2 | Testes **vermelhos pelo motivo certo** para o grupo D (CA-1, CA-3, CA-5), um por rota | CA-1, CA-3, CA-5 | os testes | [x] |
| T3 | `ai/cases/[id]/reply`: visibilidade da conversa do caso, antes de ler e antes de enviar. Um commit, com a sabotagem do CA-1 | RF-1, RF-2, RF-5 | CA-1, CA-5 | [x] |
| T4 | ~~`ai/inbox` (GET)~~ **Não se aplica (Q-2 decidida: espera a T4b)**; fica na lista com destino T4b | RF-1, RF-2 | CA-1, CA-3 | [x] não se aplica (Q-2) |
| T5 | Grupos A e B: classificar e provar a propriedade (CA-7), **um commit por rota** | RF-7 | CA-4, CA-7 | [x] |
| T6 | Baixar o **teto** no commit de cada rota que sai (a soma é conferida pela varredura) | RF-4 | CA-4 | [x] |
| T7 | Mapa vivo: aresta rota de pessoa → visibilidade (`docs/architecture/expediente-e-setor.architecture.json`); fragmento `.changes/` (Q-5); afirmação de estado sobre "o `agent` vê tudo nessas rotas" (DoD 16) | DoD 13, 16, 17 | `tests/unit/mapas-de-arquitetura.test.ts`, `pnpm release:conferir` | [x] |
| T8 | Bookkeeping da spec e da linha T3.5 de `67-expediente-e-setor/04-tarefas.md`, em PR próprio **depois do merge** | — | — | [x] (#224) |

**Feito em 2026-12-04** (#213, #216, #217, #222; ver `05-revisao.md`, "Entregas"). T8 é este PR e só passa a `[x]` no merge dele.

**Ordem:** T0 → T1 → T2 → T3 → T4 → T5 → T6 → T7 → T8. **Um PR ou vários?** Sugestão (Q-3): **um PR para o
grupo D** (poucas linhas, mudança de resultado) e **outro para as classificações A e B** (sem mudança de resultado), para
reverter um sem o outro.

**Fora das tarefas, por decisão:** escrita (grupo C → T4b) e `ai/inbox` GET (grupo D → T4b). **A T4b inclui a mudança de código dessas 4 rotas** (`ai/inbox` GET, `ai/inbox/[id]`, `resolve-all`, `demandas/[id]`), que usam o client admin: a policy sozinha não as fecha. A linha da T4b de `67-expediente-e-setor/04-tarefas.md` foi atualizada com isso; MCP e handlers compartilhados (T3.6), notas (#137),
tabelas cuja regra é da T4b (`agent_inbox_items` sem conversa, `lead_notes`, `demandas`).
