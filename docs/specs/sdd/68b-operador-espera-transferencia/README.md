---
issue: 68
status: em-revisao
branch-spec: docs/68-spec-b-operador-espera-transferencia
pr-spec: "-"
branch-impl: "-"
pr-impl: "-"
---

# Operador, tempo de espera e transferência por setor (PRD-02, spec B)

**Issue:** [#68](https://github.com/itConesul/CRMPI/issues/68)
**Estado:** `em-revisao`  <!-- rascunho | em-revisao | aprovada | implementando | concluida | substituida -->
**Medido em:** `14209ed`

## Resumo
Fecha o que a spec A deixou na #68, em três entregas independentes:

1. **O atendente liga e desliga a própria disponibilidade** de qualquer tela. Hoje só um gerente consegue, na aba
   Equipe: um `agent` não tem como entrar no rodízio.
2. **A lista mostra há quanto tempo o cliente espera**, com cor (verde, amarelo, vermelho), calculado de
   `last_inbound_at` e `last_outbound_at` **contando só o expediente da organização**, com o tempo corrido ao lado, e
   que some assim que o atendente responde.
3. **Um gerente transfere a conversa para um setor**, entre os departamentos das unidades a que tem acesso. Transferir
   para um colega já existe; **a nota passa a ser obrigatória nas duas** (DT-02 alterada em 2026-12-17).

**Schema só na T3:** a transferência para setor usa uma função atômica no banco (decisão do dono, Q-1, 2026-12-13), que
só segue com a proposta de schema aprovada na issue #68. T1 e T2 não mudam schema.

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
- [x] Impacto em schema, RLS, API e `.changes/` declarado
- [ ] Living System Checklist respondido em `02-design.md`
- [ ] Perguntas Q-1 a Q-7 decididas no review (Q-6 e Q-7 pendentes do dono)
- [ ] Dono reaprovou o texto de 2026-12-17 em `05-revisao.md`
