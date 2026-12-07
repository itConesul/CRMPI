# Unidades, departamentos e funis: quem vê o quê, e um funil que alimenta outro

**Issue:** ainda não aberta. O número `263` é reservado na pasta (a última issue do repo é a #262). Abrir a issue e, se o número for outro, renomear a pasta.
**Origem:** decisões do dono do produto em 2026-12-07 (texto integral em [`05-revisao.md`](05-revisao.md)). Estende a #67 (departamentos) e absorve a #135 (número pertence a um departamento).
**Estado:** `aprovada` (2026-12-07) — implementação liberada, PR a PR
**Autor:** Sciuba (com Claude)
**Medido em:** `7e194be6d` (develop). Leitura de código e do `baseline.sql`. Nada foi executado.

## Resumo
Hoje a organização tem departamentos (setores) que isolam **conversas**. Faltam: um nível acima do departamento (a **unidade**),
funis que pertençam a um departamento, acesso a funil **pessoa a pessoa** para atendentes, gerentes limitados a unidades,
contatos que só aparecem a quem tem relação com eles, número de WhatsApp preso a um departamento, funil de entrada
configurado, e a passagem automática "ganho no funil A cria card no funil B".

🔒 **Toca o banco e muda quem vê o quê.** Nenhuma migration antes da aprovação do dono. Nada é ligado sozinho: tudo nasce atrás de um
interruptor desligado, e instalação com uma organização, sem unidades, continua igual.

## Documentos
| Arquivo | Conteúdo |
|---|---|
| [`01-requisitos.md`](01-requisitos.md) | O quê, critérios de aceite, fora de escopo |
| [`02-design.md`](02-design.md) | Modelo de dados (DIRC), regra de visibilidade por papel, pseudocódigo, telas, laços de retorno, anti-laço |
| [`03-testes.md`](03-testes.md) | Critério → prova |
| [`04-tarefas.md`](04-tarefas.md) | Divisão em PRs, na ordem de entrega |
| [`05-revisao.md`](05-revisao.md) | Decisões do dono, perguntas em aberto, contradições com o código, aprovação |

## Checklist de aprovação
- [x] Cada requisito rastreia para uma decisão do dono (D1 a D10)
- [x] Afirmações sobre o código existente citam arquivo; o que não foi medido está em "NÃO VERIFICADO"
- [x] Todo critério de aceite tem dono de prova
- [x] Fora de escopo explícito
- [x] Impacto em schema, RLS, API e `.changes/` declarado
- [x] Living System Checklist respondido
- [ ] Perguntas em aberto (Q-1 a Q-12) respondidas pelo dono
- [ ] Aprovação registrada em `05-revisao.md`

**Nenhum código é escrito antes da aprovação.**
