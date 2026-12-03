# Aplicar o filtro de setor nas rotas que servem uma pessoa (T3.5 da #67)

**Issue:** #67 — https://github.com/itConesul/CRMPI/issues/67 (tarefa **T3.5** de `docs/specs/sdd/67-expediente-e-setor/04-tarefas.md`; não há issue própria, como as outras T3.x)
**Estado:** `implementando`  <!-- rascunho | em-revisao | aprovada | implementando | concluida | substituida -->
**Autor:** cMoreiraSul (com Claude)
**Medido em:** `f38dc38` (develop, 2026-12-02); reescrita da versão de `a28f695` (2026-11-30)

## Resumo
A T3.4 entrega a **função** que decide quem vê o quê (`lib/visibilidade/`) e a **varredura** que acusa quem lê com client
admin sem passá-la. Ela **não migra nenhuma rota**. Esta tarefa migra: cada rota que **serve uma pessoa** com client admin e
lê conversa (ou tabela do F6) passa a filtrar pelo mesmo conjunto que a RLS entregaria àquela pessoa, e sai da lista de
exceções `pessoa` da varredura. **Uma rota por commit, cada uma com o teste de que o `agent` de outro setor não a vê.**

**Efeito visível (Q-4 da T3.4, já respondida pelo dono):** hoje essas rotas devolvem tudo da organização a um `agent` em
`visibility_mode = own`, porque o client admin ignora a regra. Passam a devolver menos. É a correção pretendida e vai num
fragmento de `.changes/`.

**Pré-requisitos cumpridos em 2026-12-02:** a T3.4 (#160) e a correção do push (#189, #191) estão na `develop`; o código só espera a aprovação desta spec. **O escopo é bem menor que o da primeira versão:** das 14 rotas da lista `pessoa`, só 1 migra agora (`ai/cases/[id]/reply`; `ai/inbox` GET espera a T4b, Q-2 decidida); 9 são classificadas (exige uma categoria nova na varredura da T3.4, Q-1) e 3 ficam para a T4b (`02-design.md` §2; T0 em `05-revisao.md`).

## Documentos
| Arquivo | Conteúdo |
|---|---|
| [`01-requisitos.md`](01-requisitos.md) | O quê |
| [`02-design.md`](02-design.md) | Como (inclui o inventário medido e o que ele **não** prova) |
| [`03-testes.md`](03-testes.md) | Prova |
| [`04-tarefas.md`](04-tarefas.md) | Ordem de implementação e pré-requisitos |
| [`05-revisao.md`](05-revisao.md) | Review e aprovação |

## Checklist de aprovação
- [ ] Cada requisito rastreia para a decisão F6/Q-4 ou para a spec da T3.4
- [ ] Toda afirmação sobre o código existente cita arquivo e foi verificada (ou está em "NÃO VERIFICADO")
- [ ] Todo critério de aceite tem dono de prova em `03-testes.md`
- [ ] Fora de escopo está explícito
- [ ] Impacto em schema, RLS, API e `.changes/` declarado
- [ ] Living System Checklist respondido em `02-design.md`
- [ ] As perguntas Q-1 a Q-5 respondidas e registradas em `05-revisao.md`
- [ ] Revisor registrou a aprovação em `05-revisao.md`

**Nenhum código é escrito antes da aprovação.** O PR de código cita esta spec e segue `04-tarefas.md`.
