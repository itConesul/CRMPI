# A atividade passa a dizer de qual conversa veio (T3.3 da #67)

**Issue:** #67 — https://github.com/itConesul/CRMPI/issues/67 (tarefa **T3.3** de `docs/specs/sdd/67-expediente-e-setor/04-tarefas.md`; decisão F6-2 do dono, 2026-11-27; não há issue própria, como as outras T3.x)
**Estado:** `concluida`  <!-- rascunho | em-revisao | aprovada | implementando | concluida | substituida -->
**Autor:** cMoreiraSul (com Claude)
**Medido em:** `a28f695` (develop, 2026-11-30)

## Resumo
A linha do tempo do lead (`crm_lead_activities`) guarda, em oito tipos, conteúdo **de conversa** (o que a IA extraiu do
atendimento, a passagem para humano, assumir, transferir, liberar e pausar a IA, e o retorno que a IA agenda), mas **não diz de qual conversa a linha
veio**. Sem isso, a RLS da T4b não tem como esconder a atividade de quem não vê a conversa. Esta tarefa **só grava**: uma
coluna `conversation_id` nulável com **FK composta** `(conversation_id, organization_id)`, o backfill do histórico, e os seis emissores passando a preenchê-la. **A regra que lê a
coluna é da T4b.** Linha cuja origem não se identifica fica `null`, e a regra do dono a dá só a `manager`+.

É a **única migration 🔒 da T3 que não depende de uma pergunta aberta** (P-B..P-E são das outras tabelas, T3.3b).

## Documentos
| Arquivo | Conteúdo |
|---|---|
| [`01-requisitos.md`](01-requisitos.md) | O quê |
| [`02-design.md`](02-design.md) | Como (inclui a medição que o sustenta) |
| [`03-testes.md`](03-testes.md) | Prova |
| [`04-tarefas.md`](04-tarefas.md) | Ordem de implementação |
| [`05-revisao.md`](05-revisao.md) | Review e aprovação |

## Checklist de aprovação
- [x] Cada requisito rastreia para um trecho da decisão F6-2 ou da spec da #67
- [x] Toda afirmação sobre o código existente cita arquivo e foi verificada (ou está em "NÃO VERIFICADO")
- [x] Todo critério de aceite tem dono de prova em `03-testes.md`
- [x] Fora de escopo está explícito
- [x] Impacto em schema, RLS, API e `.changes/` declarado
- [x] Living System Checklist respondido em `02-design.md`
- [x] As perguntas Q-1 a Q-7 respondidas e registradas em `05-revisao.md`
- [x] Revisor registrou a aprovação em `05-revisao.md`

Aprovada pelo Sciuba em 2026-11-30 ([review `APPROVED` do PR #158](https://github.com/itConesul/CRMPI/pull/158#pullrequestreview-6117653724), sobre `5942a2e`). As caixas acima foram marcadas com base nessa aprovação.
**Implementada e mergeada em 2026-12-01**, em dois PRs: o banco ([#170](https://github.com/itConesul/CRMPI/pull/170), merge `83b822a`) e o código ([#180](https://github.com/itConesul/CRMPI/pull/180), merge `d28748c`), seguindo `04-tarefas.md`; os desvios estão em `05-revisao.md`. **A coluna é gravada e ninguém a lê ainda**: a regra é da T4b. **Pendência antes da T4b:** a união do nono dígito (bloco da 0198) não reaponta a coluna.
