# 05 — Revisão e aprovação

## Perguntas (cada uma com a recomendação da spec; **nenhuma respondida ainda**)

| # | Pergunta | Recomendação desta spec | Por que importa |
|---|---|---|---|
| **Q-1** | Quem não vê a conversa deixa de receber o push (**filtrar o destinatário**), ou recebe um aviso genérico sem o texto ("Nova mensagem")? | **Filtrar.** Quem não pode abrir a conversa não ganha nada com o aviso, e o aviso revela que existe conversa e quando. É o que `podeVerConversa` já decide (RF-6) | Decide o desenho inteiro de `destinatarios.ts`. Aviso genérico exigiria um segundo payload e muda o contrato com o service worker |
| **Q-2** | Dois PRs: **Fase A** (membro ativo e papel, já) e **Fase B** (visibilidade, depois do código da T3.4)? | **Sim.** O D3 (revogado recebe) é defeito real hoje e não depende da T3.4 | Sem a divisão, o D3 espera a T3.4 inteira. Com ela, a Fase B muda sozinha se o contrato da T3.4 mudar |
| **Q-3** | A revogação **apaga** as inscrições de push do usuário naquela organização (quem for reativado reassina)? | **Sim.** O `endpoint` identifica o aparelho (dado pessoal) e não há razão para guardá-lo de ex-membro. O filtro de membro ativo continua sendo a fonte da verdade | Muda a experiência de quem é reativado (precisa assinar de novo) e é uma escrita nova na rota de revogação |
| **Q-4** | `user.mentioned` **sem** `conversation_id` falha fechada (não envia), em vez de cair na caixa de entrada como hoje? | **Sim.** Sem conversa não há como decidir visibilidade; o emissor atual **sempre** traz o id (`notes/route.ts:139`), então só um emissor futuro cairia aqui. Muda o teste `push.handler.test.ts:98` | É a regra "na dúvida, não envia" aplicada a um caso que hoje manda o aviso |
| **Q-5** | O PR declara o efeito num fragmento `.changes/` `nada_mudou` + `corrigido` (precedente #147), dizendo **quem deixa de receber**? | **Sim.** É mudança de o que o operador percebe, ainda que só onde o push está ligado (VAPID configurado) | Quem hoje recebe push de conversa que não vê (incluindo `agent` em `own`) deixa de receber. Sem o fragmento, parece regressão |
| **Q-6** | O **SSRF do `endpoint`** (a rota de inscrição aceita qualquer URL e o servidor faz POST HTTPS a ela, para qualquer membro, `viewer` inclusive) vai em **issue própria**? | **Sim, issue própria**, severidade a avaliar. Não se corrige aqui: é outra superfície (validação de entrada) e misturaria dois PRs de segurança | Está **medido por leitura**, não explorado (`02-design.md` §1). Fora de escopo para não atrasar a Fase A |
| **Q-7** | O emissor da menção **também** filtra por papel (defesa em profundidade), além do consumidor? | **Sim.** Filtro de um lado só reabre o defeito quando surgir um segundo emissor ou consumidor. Custa uma coluna a mais na leitura e **corta** chamadas a `auth.admin.getUserById` | Duplica uma checagem simples, com fonte da verdade declarada (papel `agent`+ = quem lê notas, `requireRole("agent")`) |

## Decisões
Cada resposta entra aqui, com o link de onde veio.

| Data | Pergunta | Decisão | Efeito no design | Confirmado por |
|---|---|---|---|---|
| — | — | — | — | — |

## Comentários de review

| Data | Quem | Ponto | Como foi atendido |
|---|---|---|---|
| — | — | — | — |

## Medições de pré-implementação
- **T0 (sonda do receiver HTTPS):** a preencher. Se falhar, registrar aqui o **NÃO PROVADO** de CA-6.

## Aprovação
- [ ] **Spec aprovada por:** (revisor), em (data) — implementação liberada, em PR novo para a `develop`, seguindo `04-tarefas.md`
- [ ] **Q-1 a Q-7** respondidas e registradas acima
