# O aviso da Central passa a dizer de qual conversa veio (T3.3b da #67)

**Issue:** #67 — https://github.com/itConesul/CRMPI/issues/67 (tarefa **T3.3b** de `docs/specs/sdd/67-expediente-e-setor/04-tarefas.md`; decisão F6-1 do dono, 2026-11-27; item 2 do plano de fechamento de 2026-12-01; não há issue própria, como as outras T3.x)
**Estado:** `implementando`  <!-- rascunho | em-revisao | aprovada | implementando | concluida | substituida -->
**Autor:** cMoreiraSul (com Claude)
**Medido em:** `e823be3` (develop, 2026-12-02)

## Resumo
A Central de avisos (`agent_inbox_items`) guarda avisos sobre uma conversa específica (handoff, mensagem presa, retorno
prometido sem dono, conversa sem responsável…), mas **só liga o aviso à conversa por `ref_kind`/`ref_id`, texto livre e
polimórfico**. Sem uma coluna que diga a conversa, a RLS da T4b não tem como esconder o aviso de quem não vê a conversa
(a tabela está no Realtime e hoje qualquer membro da organização, `viewer` inclusive, lê todas as linhas). Esta tarefa
**só grava**: `conversation_id` nulável com **FK composta**, o backfill do que tem origem comprovável, e os emissores que
conhecem a conversa passando a preenchê-la. **A regra que lê a coluna é da T4b.**

Mesmo molde da [T3.3](../67-t3-3-atividade-diz-a-conversa/README.md) (`crm_lead_activities`, migration `0245`), uma tabela
por PR, como o plano manda. **Esta spec cobre só `agent_inbox_items`.** As outras duas tabelas da T3.3b estão resolvidas
na seção "Decisões sobre as outras duas tabelas" de `02-design.md`: **`demandas` não precisa de coluna** (o vínculo já
existe em `demanda_conversas`) e **`lead_notes` não ganha coluna** (decisão (a) de Cauan, a confirmar pelo dono).

## Documentos
| Arquivo | Conteúdo |
|---|---|
| [`01-requisitos.md`](01-requisitos.md) | O quê |
| [`02-design.md`](02-design.md) | Como (inclui a medição que o sustenta) |
| [`03-testes.md`](03-testes.md) | Prova |
| [`04-tarefas.md`](04-tarefas.md) | Ordem de implementação |
| [`05-revisao.md`](05-revisao.md) | Review e aprovação |

## Checklist de aprovação
- [ ] Cada requisito rastreia para um trecho da decisão F6-1 ou da spec da #67
- [ ] Toda afirmação sobre o código existente cita arquivo e foi verificada (ou está em "NÃO MEDIDO")
- [ ] Todo critério de aceite tem dono de prova em `03-testes.md`
- [ ] Fora de escopo está explícito
- [ ] Impacto em schema, RLS, API e `.changes/` declarado
- [ ] Living System Checklist respondido em `02-design.md`
- [ ] As perguntas Q-1 a Q-4 respondidas e registradas em `05-revisao.md`
- [ ] Revisor registrou a aprovação em `05-revisao.md`
