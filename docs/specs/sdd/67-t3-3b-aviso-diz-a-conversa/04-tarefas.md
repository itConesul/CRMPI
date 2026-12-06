# 04 — Tarefas

Pequenas, na ordem; cada uma deixa o repo verde. **Só começam com o estado do `README.md` em `aprovada`.** É 🔒 (toca o
banco): migration em `supabase/migrations/`, apêndice idempotente no `baseline.sql` (acima do bloco de varredura de
`anon`), linha no `MANIFEST.md`, tipos regenerados **só no trecho da tabela**.

| # | Tarefa | Cobre | Prova | Feito |
|---|---|---|---|---|
| T0 | **Medir, só leitura:** (i) `queue/queue.ts:317,416` e `cron/scheduler.ts:179` (o `ref_kind` de `job_dead`, e se a conversa está no escopo); (ii) `human-handoff.ts` e `orchestrator.ts` (a conversa está no escopo? de onde vem?); (iii) o `ref_kind` que `desfecho-do-envio.ts` e `recover-stuck-messages` gravam quando não há conversa; (iv) a contagem por `ref_kind` num banco de dev e no `deskcomm-fresh`. Resultado em `05-revisao.md`. **Se a T0 achar outro kind com conversa, a lista cresce antes de qualquer teste** | RF-2, RF-6 | resultado escrito | [x] (#201; corrigida no #203) |
| T1 | **Testes vermelhos primeiro:** invariante `aviso-diz-a-conversa` (CA-1, CA-2, CA-5, CA-6, CA-8), testes de emissor (CA-3, CA-9), de tipo (CA-4) e `avisos-de-conversa.test.ts` (CA-7). Ver cada um vermelho **pelo motivo certo** | CA-1 a CA-9 | os testes | [x] (#201, #203) |
| T2 | **Migration `0250` + apêndice do baseline + `MANIFEST`**: coluna, FK composta (`on delete set null (conversation_id)`), índice parcial e o `UPDATE` de §2.1, **nesta ordem**. Conferir o índice único `(id, organization_id)` (0245); **número = o próximo livre na hora** (`git fetch` e merge da `develop` antes). Sem função, gatilho ou grant. Sabotagem dos CAs 1, 2, 5, 6 | RF-1, RF-3, RF-4, RF-8, RF-9 | CA-1, CA-2, CA-5, CA-6, CA-8 | [x] (#201) |
| T3 | Regenerar o trecho de `agent_inbox_items` em `lib/database.types.ts` (não regenerar o arquivo todo) | RF-1 | `pnpm typecheck` | [x] (#201) |
| T4 | `AVISOS_DE_CONVERSA`, a união discriminada em `insertInboxItem`, `montaAvisoDeConversa` e o aviso `inbox.aviso_sem_conversa` | RF-6, RF-7 | CA-4, CA-7 | [x] (#203) |
| T5 | **Os emissores** passam a informar a conversa, **um commit cada**, cada um com seu teste (lista de §1.1; `handoff` mantém `ref_kind='contact'` e o dedupe) | RF-2 | CA-3, CA-9 | [x] (#203) |
| T6 | **`routing_unassigned`:** migration própria (o próximo número livre depois da da T2) com `create or replace function` da função que emite o aviso, **revogando `PUBLIC` e `anon`** de novo, mais o apêndice e o `MANIFEST`. **Q-3 aprovada pelo dono em 2026-12-02**: a T6 entra nesta spec | RF-2 | teste do invariante da função | [x] (#203) |
| T7 | Mapa vivo: aresta `agent_inbox_items → conversations` e o consumidor declarado (T4b) em `docs/architecture/` (≥2 arestas, DoD 13) | DoD 13 | `tests/unit/mapas-de-arquitetura.test.ts` | [x] (#203) |
| T8 | Fragmento `.changes/` `nada_mudou`; procurar afirmação de estado sobre "o aviso não diz a conversa" nos documentos de autoridade (DoD 16) | DoD 16, 17 | `pnpm release:conferir` | [x] (#203) |
| T9 | Bookkeeping da spec e da linha T3.3b em `docs/specs/sdd/67-expediente-e-setor/04-tarefas.md`, em PR próprio **depois do merge** | — | — | [x] (este registro) |

**Ordem:** T0 → T1 → T2 → T3 → T4 → T5 → T6 → T7 → T8 → T9.

**Um PR de código ou dois?** Os **dois**, como na T3.3: (1) banco: T2 + T3 (o `update.sh` aplica o baseline antes de a
imagem subir, e a coluna nulável convive com a imagem antiga); (2) código: T4 + T5 (+ T6) + T7 + T8. Rascunho se
passar de ~600 linhas.

**Depois desta spec:** a **T4b** (a policy que lê a coluna, com a P-C e a P-E respondidas e a Q-4 decidida) e a **T3.5**
(o filtro nas rotas `ai/inbox`).
