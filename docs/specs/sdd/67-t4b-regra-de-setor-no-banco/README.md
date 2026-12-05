# A regra de setor no banco (T4b da #67)

**Issue:** #67 — https://github.com/itConesul/CRMPI/issues/67 (tarefa **T4b** de `docs/specs/sdd/67-expediente-e-setor/04-tarefas.md`)
**Estado:** `implementando` (spec e proposta de schema aprovadas em 2026-12-04 pelo dono do produto)
**Autor:** Sciuba (com Claude)
**Medido em:** `87ebcf7` (develop, 2026-12-04), por leitura de código e do `baseline.sql`. Nada foi executado.

## Resumo
O isolamento por setor ainda não existe no banco: `fn_can_view_conversation` não conhece setor e várias tabelas com
conteúdo de conversa só conferem a organização. Esta tarefa faz o banco aplicar a regra já decidida na #67 e fecha as
rotas com client admin que a RLS não alcança.

🔒 **Toca o banco e muda quem vê o quê.** Nenhuma migration antes da aprovação do dono registrada na #67.

## Documentos
| Arquivo | Conteúdo |
|---|---|
| [`01-requisitos.md`](01-requisitos.md) | O quê e fora de escopo |
| [`02-design.md`](02-design.md) | Como, tabela a tabela |
| [`03-testes.md`](03-testes.md) | Critério → prova |
| [`04-tarefas.md`](04-tarefas.md) | Ordem de implementação |
| [`05-revisao.md`](05-revisao.md) | Perguntas ao dono e aprovação |

## Checklist de aprovação
- [ ] Cada requisito rastreia para a #67
- [ ] Toda afirmação sobre o código existente foi verificada (ou está em "NÃO VERIFICADO")
- [ ] Todo critério de aceite tem dono de prova
- [ ] Fora de escopo explícito
- [ ] Impacto em schema, RLS, API e `.changes/` declarado
- [ ] Living System Checklist respondido
- [x] Perguntas Q-1 a Q-7 respondidas
- [x] Aprovação registrada em `05-revisao.md`

**Nenhum código é escrito antes da aprovação.**
