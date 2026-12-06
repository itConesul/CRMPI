# Resposta de quem não é titular mantém as não lidas

**Issue:** #176 — https://github.com/itConesul/CRMPI/issues/176
**Estado:** `implementando`  <!-- rascunho | em-revisao | aprovada | implementando | concluida | substituida -->
**Autor:** Sciuba (com Claude)
**Medido em:** `83b822acb` (develop, 2026-12-01)

## Resumo
A #70 impediu que abrir uma conversa zerasse as não lidas de outro atendente; responder ainda zera (Q5).
Em conversa com titular, só a resposta dele passa a zerar. Tem **migration** (`0246`).

O dono do produto pediu a implementação junto com a spec. O PR de código (#178) ficou em rascunho até a
aprovação (#177).

## Documentos
| Arquivo | Conteúdo |
|---|---|
| [`01-requisitos.md`](01-requisitos.md) | O quê |
| [`02-design.md`](02-design.md) | Como |
| [`03-testes.md`](03-testes.md) | Prova |
| [`04-tarefas.md`](04-tarefas.md) | Ordem de implementação |
| [`05-revisao.md`](05-revisao.md) | Review e aprovação |

## Checklist de aprovação
- [ ] Cada requisito rastreia para um trecho da issue
- [ ] Toda afirmação sobre o código existente cita arquivo e foi verificada
- [ ] Todo critério de aceite tem dono de prova em `03-testes.md`
- [ ] Fora de escopo está explícito
- [ ] Impacto em schema, RLS, API e `.changes/` declarado
- [ ] Living System Checklist respondido em `02-design.md`
- [x] Revisor registrou a aprovação em `05-revisao.md`
