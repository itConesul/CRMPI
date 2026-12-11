---
issue: 71
status: implementada
branch-spec: docs/71-spec-agendamento
pr-spec: https://github.com/itConesul/CRMPI/pull/270
branch-impl: "-"
pr-impl: https://github.com/itConesul/CRMPI/pull/294, https://github.com/itConesul/CRMPI/pull/295, https://github.com/itConesul/CRMPI/pull/296
---

# Agendamento de mensagens (PRD-05, spec B)

**Issue:** [#71](https://github.com/itConesul/CRMPI/issues/71)
**Estado:** `concluida`  <!-- rascunho | em-revisao | aprovada | implementando | concluida | substituida -->
**Medido em:** `8df4111`

## Resumo
O atendente escreve uma mensagem, escolhe data e hora, e ela sai com o navegador fechado. As pendentes
aparecem na conversa e podem ser canceladas. Se na hora do envio algo impedir, ela não sai e alguém é avisado.

A [spec A](https://github.com/itConesul/CRMPI/pull/269) cobre o restante do PRD-05. Esta spec não depende
do merge dela. A numeração continua em RF-11 e CA-21 para os IDs não se repetirem na #71.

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
- [x] Cada requisito rastreia para um trecho da issue ou regra do repositório
- [x] Toda afirmação sobre o código existente cita arquivo e foi verificada
- [x] Todo critério de aceite tem dono de prova em `03-testes.md`
- [x] Fora de escopo está explícito
- [x] Impacto em schema, RLS, API e `.changes/` declarado
- [x] Living System Checklist respondido em `02-design.md`
- [x] Perguntas Q-1 a Q-4 decididas e confirmadas pelo dono do produto em 2026-12-08
- [x] Proposta de schema comentada na #71 e aprovada pelo dono do produto
- [x] Revisor registrou a aprovação em `05-revisao.md`
