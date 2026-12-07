---
issue: 71
status: em-implementação
branch-spec: docs/71-spec-respostas-e-janela
pr-spec: https://github.com/itConesul/CRMPI/pull/269
branch-impl: "-"
pr-impl: "-"
---

# Respostas rápidas com `/` e janela de 24 h (PRD-05, spec A)

**Issue:** [#71](https://github.com/itConesul/CRMPI/issues/71)
**Estado:** `implementando`  <!-- rascunho | em-revisao | aprovada | implementando | concluida | substituida -->
**Medido em:** `8df4111`

## Resumo
O atendente passa a escolher a resposta rápida pelo teclado, com os nomes do cliente e o próprio
preenchidos. Fora da janela de 24 h, consegue reabrir a conversa por um modelo aprovado com variáveis,
e o servidor recusa o texto livre que a plataforma recusaria, avisando quando o barrado é uma automação.

O **agendamento de mensagens**, a outra metade do PRD-05, tem spec própria (spec B) porque muda o banco.

## Documentos
| Arquivo | Conteúdo |
|---|---|
| [`01-requisitos.md`](01-requisitos.md) | O quê |
| [`02-design.md`](02-design.md) | Como |
| [`03-testes.md`](03-testes.md) | Prova e matriz de rastreabilidade |
| [`04-tarefas.md`](04-tarefas.md) | Ordem de implementação |
| [`05-revisao.md`](05-revisao.md) | Review e aprovação |

## Checklist de aprovação
- [ ] Cada requisito rastreia para um trecho da issue
- [ ] Toda afirmação sobre o código existente cita arquivo e foi verificada
- [ ] Todo critério de aceite tem dono de prova em `03-testes.md`
- [ ] Fora de escopo está explícito
- [ ] Impacto em schema, RLS, API e `.changes/` declarado
- [ ] Living System Checklist respondido em `02-design.md`
- [x] Perguntas Q-1 a Q-5 decididas
- [ ] Revisor registrou a aprovação em `05-revisao.md`
