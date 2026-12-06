# 04 — Tarefas

Pequenas, na ordem em que serão implementadas; cada uma deixa o repo verde. **Só começam depois que o estado do
`README.md` for `aprovada`.** Esta tarefa é 🔒 (toca o banco), então segue a doutrina de migrations do `CLAUDE.md`: arquivo em
`supabase/migrations/`, apêndice idempotente no `baseline.sql`, linha no `MANIFEST.md`, tipos regenerados.

| # | Tarefa | Cobre | Prova | Feito |
|---|---|---|---|---|
| T0 | **Medir, só leitura:** o `payload` dos tipos de `ActivityType` que ninguém leu (a **Q-3** está decidida: os sete mais `followup_scheduled`); **o chamador de `schedule-followup.ts`** (a conversa está no escopo dele?) e **quem escreve `followup_cancelled`** (pendência conhecida, só leitura); o `retorno-crm.ts:392` **já está decidido** (RF-10, fora dos emissores); a contagem dos oito tipos por situação de origem no banco de dev e no `deskcomm-fresh` (consulta da T3.2 (iv)); **quais dos seis emissores chamam `registraFalhaDeAtividade`** (R-2). Resultado em `05-revisao.md`. **Se a T0 achar outro tipo que carrega conversa, a lista cresce antes de qualquer teste** | RF-2, RF-6 | resultado em `05-revisao.md` | [x] |
| T1 | **Testes vermelhos primeiro:** o invariante `atividade-diz-a-conversa` com as 9 situações de CA-1, CA-5 (o cruzado vermelho pela FK ainda inexistente; **o caso da transferência com sessão real fica como regressão**: passa antes e depois, e a sabotagem de §03 o faz reprovar) e CA-6; os testes dos emissores (CA-3), o de tipo (CA-4) e **o das duas populações de `followup_scheduled` (CA-9)**. Ver cada um vermelho **pelo motivo certo** | CA-1, CA-3 a CA-7, CA-9 | os testes | [x] |
| T2 | **Migration + apêndice do baseline + `MANIFEST`:** índice único `(id, organization_id)` em `conversations`, coluna, FK composta (bloco `do`, com `on delete set null (conversation_id)`), índice parcial e os três `UPDATE`s de §2.4, **nesta ordem**. **Sem função, gatilho ou grant.** **Número = o próximo livre** (`ls supabase/migrations`; o #156 está mergeado e a última é a `0244`, então a `0245`); `git fetch` e merge da `develop` antes. Verde em CA-1, CA-2, CA-5, CA-6; sabotagem | RF-1, RF-3, RF-4, RF-5, RF-8, RF-9 | CA-1, CA-2, CA-5, CA-6 | [x] |
| T3 | Regenerar `lib/database.types.ts` | RF-1 | `pnpm typecheck` | [x] |
| T4 | **`ATIVIDADES_DE_CONVERSA`**, a união discriminada em `EmitLeadActivityInput`/`AgentActivityInput`, `conversation_id` em `buildLeadActivityRow` e em `agent-activity.ts`, e o aviso de §2.2. O compilador passa a apontar **todo** chamador dos **sete** tipos que exigem conversa sem ela; **`followup_scheduled` fica de fora do gate** (tem dois caminhos, o do CRM não tem conversa), coberto por teste próprio (CA-3, CA-9) | RF-6, RF-7 | CA-4, CA-7 | [x] |
| T5 | **Os seis emissores** passam a informar a conversa (§2.5), um por commit, cada um com seu teste. **O caminho do CRM (`retorno-crm.ts`) não muda**: o CA-9 prova que ele segue sem conversa e com `source_id` = id do lead | RF-2, RF-10 | CA-3, CA-9 | [x] |
| T6 | Onde um emissor de conversa **não** chama `registraFalhaDeAtividade`, ligá-lo (R-2). Só o que a T0 mostrou faltar | RF-2 | teste do emissor | [x] |
| T7 | Mapa vivo: aresta "atividade → conversa" com ≥2 arestas e o consumidor declarado (policy da T4b) em `docs/architecture/` (DoD 13); `docs/index.md` se houver doc novo | DoD 13 | `tests/unit/mapas-de-arquitetura.test.ts` | [x] |
| T8 | Fragmento `.changes/` `nada_mudou`; procurar afirmação de estado sobre "a atividade não diz a conversa" nos documentos de autoridade (DoD 16) | DoD 16, 17 | `pnpm release:conferir` | [x] |
| T9 | Bookkeeping da spec e da linha T3.3 em `docs/specs/sdd/67-expediente-e-setor/04-tarefas.md` (caixas e "Evidência"), em PR próprio **depois do merge** | — | — | [x] (#183) |

**Implementação (conferida na `develop`):** T0 a T3 no PR do banco, [#170](https://github.com/itConesul/CRMPI/pull/170) (merge `83b822a`, migration `0245`); T4 a T8 no PR do código, [#180](https://github.com/itConesul/CRMPI/pull/180) (merge `d28748c`). A T3 (tipos) foi um transplante só do trecho da tabela. **A T9 é o PR que escreve esta nota**; a caixa dela passa a `[x]` depois do merge dele. Os desvios estão em `05-revisao.md`.

**Ordem:** T0 → T1 → T2 → T3 → T4 → T5 → T6 → T7 → T8 → T9. A T1 vem antes de qualquer código: o invariante vermelho é o que
prova que o backfill não chuta e que a migration é idempotente.

**Um PR de código ou dois?** Uma sugestão (**Q-7**): **dois**, na ordem T2+T3 (banco, que o `update.sh` aplica antes de a imagem
subir) e T4+T5+T6 (código). Assim o banco novo convive com a imagem antiga (coluna nulável) e um rollback de imagem não mexe no
banco. Se o revisor preferir um PR só, a ordem interna é a mesma.

**Depois desta spec:** a **T3.3b** (as outras tabelas), a **T4b** (a policy que lê a coluna, com a **Pergunta 5** respondida)
e a **T3.5** (a composição lead E conversa nas rotas).

**Fora das tarefas, por decisão:** policy, regra de visibilidade, composição lead E conversa (Pergunta 5), as outras tabelas
sem `conversation_id` (T3.3b), remover o `payload.conversation_id` duplicado e a proporção real de linhas sem origem.
