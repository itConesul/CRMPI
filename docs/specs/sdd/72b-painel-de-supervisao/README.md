---
issue: 72
status: aprovada
branch-spec: docs/72b-spec-b-painel-de-supervisao
pr-spec: https://github.com/itConesul/CRMPI/pull/325
branch-impl: (nenhuma)
pr-impl: (nenhum)
---

# Painel de supervisão ao vivo (PRD-06, spec B)

**Issue:** [#72](https://github.com/itConesul/CRMPI/issues/72)
**Estado:** `aprovada`  <!-- rascunho | em-revisao | aprovada | implementando | concluida | substituida -->
**Medido em:** `6c585ff` (`origin/develop`, 2026-12-14)
**Depende de:** spec A ([`72-ciclo-de-vida-e-etiquetas`](../72-ciclo-de-vida-e-etiquetas/README.md)) e do heartbeat do atendente (#310) para o "Online" dizer a verdade.

## Resumo
O gerente ganha a tela `/app/supervisao`: quantas conversas estão **na fila**, **em atendimento** e
**finalizadas hoje**, o **tempo médio de espera (TME)** do dia e uma **tabela por operador** (online ou
não, chats abertos, TME). A tela se atualiza sozinha.

**A mudança de banco é uma só: uma função de leitura (`SECURITY INVOKER`), sem tabela nem coluna nova.**
Mesmo assim ela é **proposta de schema** e, pela regra da #72, **não é escrita antes da aprovação do dono
do produto** (veja [`05-revisao.md`](05-revisao.md), Q-7). A tela e a rota só começam depois dela.

A pergunta que a #72 deixou aberta — "`attendance_sessions` só se o TME por reabertura não puder ser
derivado" — está respondida no [`02-design.md`](02-design.md) §1: **pode ser derivado**, porque a sessão
de atendimento já existe como `demandas`. Nenhuma tabela nova.

## Documentos
| Arquivo | Conteúdo |
|---|---|
| [`01-requisitos.md`](01-requisitos.md) | O quê |
| [`02-design.md`](02-design.md) | Como, e o que existe hoje |
| [`03-testes.md`](03-testes.md) | Prova e matriz de rastreabilidade |
| [`04-tarefas.md`](04-tarefas.md) | Ordem de implementação |
| [`05-revisao.md`](05-revisao.md) | Decisões, perguntas abertas e aprovação |

## Checklist de aprovação
- [ ] Cada requisito rastreia para um trecho da issue ou está marcado como acréscimo
- [ ] Toda afirmação sobre o código existente cita arquivo e foi verificada
- [ ] Todo critério de aceite tem dono de prova em `03-testes.md`
- [ ] Fora de escopo está explícito
- [ ] Impacto em schema, RLS, API e `.changes/` declarado
- [ ] Living System Checklist respondido em `02-design.md`
- [x] Perguntas Q-1 a Q-8 decididas (**Q-7 é a aprovação de schema que a #72 exige**) — pelo dono do produto, em https://github.com/itConesul/CRMPI/issues/72#issuecomment-7704442558
- [ ] Revisor registrou a aprovação em `05-revisao.md`
