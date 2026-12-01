# Push só para quem pode ver: destinatário do push de mensagem recebida e de menção

**Issue:** #120 — https://github.com/itConesul/CRMPI/issues/120 (menção em nota interna), **e** a pergunta P-A da T3.2 da #67 — https://github.com/itConesul/CRMPI/issues/67 (push de `message.received`), decidida como **tarefa própria e com prioridade, antes da T3.5** (Q-5 do [review do PR #153](https://github.com/itConesul/CRMPI/pull/153#pullrequestreview-6092298009), registrada em `docs/specs/sdd/67-t3-4-filtro-de-setor-no-servidor/05-revisao.md`)
**Estado:** `implementando`  <!-- rascunho | em-revisao | aprovada | implementando | concluida | substituida -->
**Autor:** cMoreiraSul (com Claude)
**Medido em:** `cda7136` (2026-11-27); referências conferidas de novo em `a28f695` (develop, 2026-11-30) e, nos remetentes, na rota de inscrição e na T3.4, em `83b822a` (develop, 2026-12-01)

## Resumo
O push de **mensagem recebida** vai a **todo assinante da organização**, de qualquer papel e departamento, com o texto da
mensagem (140 caracteres), o nome e a foto do contato. O push de **menção** leva 140 caracteres da nota interna a quem não
a lê. E, achado desta medição, **um membro revogado continua recebendo**: nenhum remetente confere se o membro está ativo,
e a revogação não apaga a inscrição. Esta spec muda **quem recebe**: só membro **ativo** que **pode ver** a conversa (e, na
menção, que lê notas). Sem mudança de schema, de payload nem de tela.

Só tem efeito onde o operador configurou as chaves VAPID: elas são opcionais e o instalador as grava vazias, então numa
instalação padrão o push **não sai** (`lib/env.ts`, `setup-kit/install.sh`).

## Documentos
| Arquivo | Conteúdo |
|---|---|
| [`01-requisitos.md`](01-requisitos.md) | O quê |
| [`02-design.md`](02-design.md) | Como (inclui a medição que o sustenta) |
| [`03-testes.md`](03-testes.md) | Prova |
| [`04-tarefas.md`](04-tarefas.md) | Ordem de implementação |
| [`05-revisao.md`](05-revisao.md) | Review e aprovação |

## Checklist de aprovação
- [ ] Cada requisito rastreia para um trecho da issue ou de uma decisão do dono
- [ ] Toda afirmação sobre o código existente cita arquivo e foi verificada (ou está em "NÃO VERIFICADO")
- [ ] Todo critério de aceite tem dono de prova em `03-testes.md`
- [ ] Fora de escopo está explícito
- [ ] Impacto em schema, RLS, API e `.changes/` declarado
- [ ] Living System Checklist respondido em `02-design.md`
- [x] As perguntas Q-1 a Q-7 respondidas e registradas em `05-revisao.md` (a Q-6 pede conversa antes do merge)
- [ ] Revisor registrou a aprovação em `05-revisao.md`

**Nenhum código é escrito antes da aprovação.** O PR de código cita esta spec e segue `04-tarefas.md`.
