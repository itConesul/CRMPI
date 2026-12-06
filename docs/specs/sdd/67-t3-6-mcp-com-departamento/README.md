# MCP com departamento no token (T3.6 da #67)

**Issue:** #67 — https://github.com/itConesul/CRMPI/issues/67 (tarefa **T3.6** de `docs/specs/sdd/67-expediente-e-setor/04-tarefas.md`)
**Estado:** `implementando` (spec e proposta de schema aprovadas em 2026-12-04 pelo dono do produto; falta a T7)
**Autor:** Sciuba (com Claude)
**Medido em:** `f38dc38a4`/develop de 2026-12-02, por leitura de código. Nada foi executado.

## Resumo
O MCP lê e escreve com `service_role` e o token não tem usuário nem setor: com o isolamento ligado, um token alcançaria
conversas de todos os departamentos. O dono decidiu (F1, 2026-11-25) que **o token passa a ter departamento** e que a
empresa inteira só vale por **escolha explícita**. Esta spec define onde isso é guardado, o que cada ferramenta aplica,
o que acontece com os tokens existentes e como se prova.

🔒 **Toca o banco.** Pela regra da #67, a proposta de schema (`02-design.md` §3) é postada na issue e aprovada pelo dono
antes de qualquer migration.

## Documentos
| Arquivo | Conteúdo |
|---|---|
| [`01-requisitos.md`](01-requisitos.md) | O quê e fora de escopo |
| [`02-design.md`](02-design.md) | Como, proposta de schema, riscos |
| [`03-testes.md`](03-testes.md) | Critério → prova |
| [`04-tarefas.md`](04-tarefas.md) | Ordem de implementação |
| [`05-revisao.md`](05-revisao.md) | Perguntas ao dono e aprovação |
| [`06-inventario-t0.md`](06-inventario-t0.md) | Medição da T0, ferramenta por ferramenta, e as perguntas que ela abriu |

**Nenhum código é escrito antes da aprovação.**
