# Push só para quem pode ver: destinatário do push de mensagem recebida e de menção

**Issue:** #120 — https://github.com/itConesul/CRMPI/issues/120 (menção em nota interna), **e** a pergunta P-A da T3.2 da #67 — https://github.com/itConesul/CRMPI/issues/67 (push de `message.received`), decidida como **tarefa própria e com prioridade, antes da T3.5** (Q-5 do [review do PR #153](https://github.com/itConesul/CRMPI/pull/153#pullrequestreview-6092298009), registrada em `docs/specs/sdd/67-t3-4-filtro-de-setor-no-servidor/05-revisao.md`)
**Estado:** `concluida`  <!-- rascunho | em-revisao | aprovada | implementando | concluida | substituida -->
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
- [x] Cada requisito rastreia para um trecho da issue ou de uma decisão do dono
- [x] Toda afirmação sobre o código existente cita arquivo e foi verificada (ou está em "NÃO VERIFICADO")
- [x] Todo critério de aceite tem dono de prova em `03-testes.md`
- [x] Fora de escopo está explícito
- [x] Impacto em schema, RLS, API e `.changes/` declarado
- [x] Living System Checklist respondido em `02-design.md`
- [x] As perguntas Q-1 a Q-7 respondidas e registradas em `05-revisao.md` (a Q-6 pede conversa antes do merge)
- [x] Revisor registrou a aprovação em `05-revisao.md`

Aprovada pelo Sciuba em 2026-12-01 ([review `APPROVED` do PR #159](https://github.com/itConesul/CRMPI/pull/159#pullrequestreview-6138496705), sobre `e294281`). As caixas acima foram marcadas com base nessa aprovação.
**Implementada e mergeada entre 2026-12-01 e 2026-12-02**, em três PRs: a Fase A ([#189](https://github.com/itConesul/CRMPI/pull/189), merge `a6bac49`), a Fase B ([#191](https://github.com/itConesul/CRMPI/pull/191), merge `48a31b5`) e o e2e com receiver HTTPS, a T5 ([#199](https://github.com/itConesul/CRMPI/pull/199), merge `bfd0ce4`), seguindo `04-tarefas.md`. **A T8 é o PR que escreve esta nota**; a caixa dela passa a `[x]` depois do merge dele. O que **não** está provado (entrega a aparelho; volume) está em `03-testes.md`, "O que esta spec NÃO prova". As issues #120 e #154 seguem abertas na data desta nota.
