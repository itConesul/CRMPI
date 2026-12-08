---
issue: 72
status: em-implementação
branch-spec: docs/72-ciclo-de-vida-e-etiquetas
pr-spec: https://github.com/itConesul/CRMPI/pull/287
branch-impl: feat/72-abas-do-atendimento
pr-impl: https://github.com/itConesul/CRMPI/pull/289
---

# Ciclo de vida do atendimento e etiquetas coloridas (PRD-06, spec A)

**Issue:** [#72](https://github.com/itConesul/CRMPI/issues/72)
**Estado:** `implementando`  <!-- rascunho | em-revisao | aprovada | implementando | concluida | substituida -->
**Medido em:** `369f093`

## Resumo
A caixa de entrada passa a mostrar o ciclo do atendimento (em atendimento, finalizadas, arquivadas)
e as etiquetas de conversa ganham cor. **Sem mudança de schema.**

O **painel de supervisão** (`/app/supervisao`) fica para a spec B: a decisão da #72 pede uma função no
banco, e ele precisa respeitar o alcance do gerente por unidade (#272, ainda fora da `develop`).

## Documentos
| Arquivo | Conteúdo |
|---|---|
| [`01-requisitos.md`](01-requisitos.md) | O quê |
| [`02-design.md`](02-design.md) | Como |
| [`03-testes.md`](03-testes.md) | Prova e matriz de rastreabilidade |
| [`04-tarefas.md`](04-tarefas.md) | Ordem de implementação |
| [`05-revisao.md`](05-revisao.md) | Review e aprovação |

## Checklist de aprovação
- [ ] Cada requisito rastreia para um trecho da issue ou está marcado como acréscimo
- [ ] Toda afirmação sobre o código existente cita arquivo e foi verificada
- [ ] Todo critério de aceite tem dono de prova em `03-testes.md`
- [ ] Fora de escopo está explícito
- [ ] Impacto em schema, RLS, API e `.changes/` declarado
- [ ] Living System Checklist respondido em `02-design.md`
- [x] Perguntas Q-1 a Q-6 decididas (a confirmar no review)
- [ ] Revisor registrou a aprovação em `05-revisao.md`
