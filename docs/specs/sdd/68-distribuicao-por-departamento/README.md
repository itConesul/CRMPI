---
issue: 68
status: em-review
branch-spec: docs/68-distribuicao-por-departamento
pr-spec: https://github.com/itConesul/CRMPI/pull/288
branch-impl: "-"
pr-impl: "-"
---

# Distribuição por departamento (PRD-02, spec A)

**Issue:** [#68](https://github.com/itConesul/CRMPI/issues/68)
**Estado:** `em-revisao`  <!-- rascunho | em-revisao | aprovada | implementando | concluida | substituida -->
**Medido em:** `96beac3`

## Resumo
A distribuição automática passa a escolher o atendente **entre os membros do departamento da conversa**,
quando o isolamento por departamento está ligado. **Sem mudança de schema.**

A `develop` já restringe o rodízio ao departamento do **número** (#272). Falta o caso em que o departamento
da conversa é outro: com o isolamento ligado, vale o da conversa.

Ficam para a spec B: botão Online/Offline do operador, cores do tempo de espera e transferência para
departamento.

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
- [x] Perguntas Q-1 e Q-2 decididas (a confirmar no review)
- [ ] Q-3 decidida no review
- [ ] Revisor registrou a aprovação em `05-revisao.md`
