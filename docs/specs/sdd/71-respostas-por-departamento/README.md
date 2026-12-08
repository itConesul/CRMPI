---
issue: 71
status: em-review
branch-spec: docs/71-spec-respostas-por-departamento
pr-spec: https://github.com/itConesul/CRMPI/pull/284
branch-impl: "-"
pr-impl: "-"
---

# Respostas rápidas por departamento (PRD-05, spec C)

**Issue:** [#71](https://github.com/itConesul/CRMPI/issues/71)
**Estado:** `em-revisao`  <!-- rascunho | em-revisao | aprovada | implementando | concluida | substituida -->
**Medido em:** `369f093`

## Resumo
A gerência liga uma resposta compartilhada a um departamento. No menu `/`, o atendente passa a ver as
respostas que servem àquela conversa, sem as dos outros setores. Com o acesso por unidade ligado
([spec 263](../263-unidades-departamentos-funis/)), o gerente fica nas unidades dele. É o que sobra do PRD-05 sem spec: a
[spec A](../71-respostas-rapidas-e-janela/) deixou de fora por exigir schema.

**Muda o banco.** Pela regra da #71, nenhuma migration é escrita antes de a proposta de schema
(`02-design.md` §4) ser comentada na issue e aprovada pelo dono do produto.

## Documentos
| Arquivo | Conteúdo |
|---|---|
| [`01-requisitos.md`](01-requisitos.md) | O quê |
| [`02-design.md`](02-design.md) | Como, com a proposta de schema |
| [`03-testes.md`](03-testes.md) | Prova e matriz de rastreabilidade |
| [`04-tarefas.md`](04-tarefas.md) | Ordem de implementação |
| [`05-revisao.md`](05-revisao.md) | Review e aprovação |

## Checklist de aprovação
- [x] Perguntas Q-1 a Q-4 decididas
- [ ] Proposta de schema comentada na #71 e aprovada pelo dono do produto
- [ ] Revisor registrou a aprovação em `05-revisao.md`
