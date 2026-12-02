# 05 — Revisão e aprovação

## Perguntas (cada uma com a recomendação da spec; **todas respondidas em 2026-11-30**, ver "Decisões")
O texto das perguntas e das recomendações abaixo é o **original**; as respostas estão na tabela "Decisões".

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
Cada resposta entra aqui, com o link de onde veio. **Fonte de todas:** comentário do Sciuba no #159,
https://github.com/itConesul/CRMPI/pull/159#issuecomment-7282706015 (2026-11-30, 15:15Z), relatando as decisões do dono.
**Seis das sete coincidem com a recomendação desta spec; a Q-6 é a exceção** (a spec recomendava "issue própria"). Nenhuma muda o design; o comentário traz só a decisão, sem
justificativa nova.

| Data | Pergunta | Decisão | Efeito no design | Confirmado por |
|---|---|---|---|---|
| 2026-11-30 | **Q-1** destinatário | **Filtrar**: quem não vê a conversa não recebe | Nenhum: é o desenho (RF-1, RF-6) | Sciuba (relato do dono) |
| 2026-11-30 | **Q-2** um ou dois PRs | **Dois PRs** (Fase A e Fase B) | Nenhum (§2.1) | Sciuba |
| 2026-11-30 | **Q-3** revogação | **Apaga as inscrições** do usuário na organização | Nenhum (RF-7, §2.5, CA-4) | Sciuba |
| 2026-11-30 | **Q-4** menção sem `conversation_id` | **Falha fechada** | Nenhum (§2.3); muda o teste `push.handler.test.ts:98` | Sciuba |
| 2026-11-30 | **Q-5** fragmento | **`.changes/` `nada_mudou` + `corrigido`, um por PR** | Nenhum (T6) | Sciuba |
| 2026-11-30 | **Q-6** SSRF do `endpoint` | **Tratada em particular; o dono conversa antes do merge.** **Não é "issue própria"**, como a spec recomendava | Texto de §1, 01, 04: "issue própria" trocado por "tratado em particular, antes do merge". **Esta spec não registra o achado em issue** e **não deve ser mergeada antes dessa conversa** (o Sciuba pediu) | Sciuba |
| 2026-11-30 | **Q-7** papel no emissor | **Conferir o papel no emissor e no consumidor** | Nenhum (§2.4, RF-4) | Sciuba |

## Comentários de review

| Data | Quem | Ponto | Como foi atendido |
|---|---|---|---|
| 2026-11-30 | Sciuba (review de `aff0d50`, #159) | R-6 incorreto: `fn_can_view_conversation` também devolve `true` ao `viewer` | R-6 reescrito (02-design): conversa sem dono em `own` é visível a `viewer`+, e o `viewer` recebe o push. Conferido em `supabase/baseline.sql:5522-5541` |
| 2026-11-30 | Sciuba | CA-1 sem o resultado esperado | CA-1 (01-requisitos e 03-testes) traz o conjunto esperado: Fase A, Fase B com o interruptor desligado, e ligado com e sem setor. O `viewer` recebe e o teste o afirma. Derivado da tabela de verdade de `67-t3-4-filtro-de-setor-no-servidor/02-design.md` §2.2; **nenhum push foi disparado** |
| 2026-11-30 | Sciuba | RF-3 sem prova para `lead.*` | CA-8 novo (01-requisitos, 03-testes), com sabotagem própria, ligado a T1 e T2 de `04-tarefas.md`. Caminho: `enviarPushAoUsuario` (`lib/notifications/web_push.ts:75`), usado por `lead.assigned`/`won`/`lost` e pela menção |
| 2026-11-30 | Sciuba | §1 e R-1 chamam o #153 de "em revisão" | §1 e R-1 passam a dizer: spec aprovada e mergeada em 2026-11-27, **código da T3.4 ainda não existe** |
| 2026-11-30 | Sciuba (comentário de 15:15Z, sobre `aff0d50`) | Decisões do dono Q-1 a Q-7; **"Não faça o merge antes da conversa sobre a Q-6"**; os ajustes de `38ee3eb` ainda não relidos | Decisões registradas em "Decisões". **Merge bloqueado até a conversa da Q-6**, e este PR **não** deve ser mergeado antes dela. Os 4 ajustes de `38ee3eb` seguem aguardando releitura |
| 2026-11-30 | Sciuba (releituras de `38ee3eb` e `1e28eab`) | **RF-7 não funcionaria como desenhada:** `revoke` usa o client de sessão e a policy `push_subscriptions_own` exige `user_id = auth.uid()`, então o `admin` apaga 0 linhas, sem erro; o CA-4 com cliente falso passa mesmo com o defeito | **Medido de novo** (banco local, transação com `rollback`): admin pela sessão apagou 0, `service_role` apagou 1. RF-7 e CA-4 (01-requisitos), §2.5, §3 e §4 (02-design), CA-4 e a sabotagem (03-testes) e T3 (04-tarefas) agora dizem que o `delete` usa o client **admin**, filtrando `organization_id` (cookie) e `user_id`. O CA-4 passa a ter **dois clientes falsos distintos** e um **invariante de banco** que prova a premissa |
| 2026-11-30 | Sciuba (releitura de `1e28eab`) | R-6: "visível a `viewer`+" inclui `agent`, que no modo `own` não vê | R-6 (02-design) agora diz "`viewer`, `manager` e `admin`" |
| 2026-11-30 | Sciuba | Decisões Q-1 a Q-7 sem registro; **Q-6 pendente da conversa em particular** | Decisões registradas desde `1e28eab`. **Q-6 segue pendente e é do dono, não desta edição:** este PR **não deve ser mergeado** antes da conversa |
| 2026-12-01 | Sciuba (releitura de `79099c9` contra `b96b91d`) | RF-7 e R-6 atendidos. Faltava: (1) preservar a conferência de destino do #165, que mora em `enviarPushDaOrg`; (2) o receiver do CA-6 em `PUSH_ENDPOINT_HOSTS_EXTRA`; (3) a T3.4 já está na `develop`; (4) platform admin no R-6; (5) arquivos e linhas | (1) RF-8, CA-9 e sabotagem novos; §2 e §3 (a função recebe `organizationId` junto da lista, para o log). (2) CA-6, T0 e T5. (3) §1, §2.1, R-1 e `04-tarefas`. (4) R-6 reescrito. (5) linhas conferidas em `83b822a`; `web_push.test.ts` marcado como existente, e a migração dele e do mock de `push.handler.test.ts` declarada. Nota factual sobre o #165 em §1, **sem** alterar a decisão da Q-6 |

## Medições de pré-implementação
- **T0 (sonda do receiver HTTPS), 2026-12-02: PASSOU.** Sonda descartável, fora do repositório, não commitada: um servidor `https` em
  `127.0.0.1:8443` com certificado autoassinado e o `webpush.sendNotification` da `web-push` instalada, com chaves VAPID geradas na hora e uma
  inscrição de mentira (`p256dh` e `auth` reais). **Sem** `NODE_EXTRA_CA_CERTS`: falha com `DEPTH_ZERO_SELF_SIGNED_CERT`, e o receiver não
  recebe nada (o controle). **Com** `NODE_EXTRA_CA_CERTS=<o certificado>`: `201`, e o receiver registra um `POST /push/abc` com 116 bytes e o cabeçalho
  `Authorization: vapid`. Então o e2e da Fase B (CA-6) é viável, desde que o processo do app suba com `NODE_EXTRA_CA_CERTS` e o `host:porta` do receiver
  esteja em `PUSH_ENDPOINT_HOSTS_EXTRA` (o destino que o #165 aceita). **Não medido:** que `endpointPermitido` aceite `127.0.0.1:8443` nesse arranjo (o
  teste unitário de `web_push.test.ts` o cobre); a sonda não passou pela rota de inscrição.

## O que o PR da Fase A mediu e provou (aguardando review)
- **Vermelho antes do código:** 25 casos reprovavam, pelos motivos certos (módulo ausente; `sendNotification` chamado para revogado; `delete` que não
  acontecia). O banco de mentira dos testes **filtra** de verdade (`tests/helpers/banco-em-memoria.ts`).
- **Sabotagens, todas pegas (10):** sem `revoked_at is null` no destinatário (4 casos) e no envio a um usuário (4); sem checar o papel na menção, no destinatário (1)
  e no consumidor (1); emissor sem papel (2); `delete` sem a organização (2) e com o client de sessão (3); "na dúvida envia" (1); sem `endpointPermitido` (1); envio
  que aceita só a organização de volta (1).
- **Banco:** `tests/invariants/push-revogacao-apaga-inscricao.test.ts` (3/3) mede a premissa do client admin: como `authenticated` (JWT do admin) o `delete`
  apaga **0** linhas sem erro; como `service_role`, **1**.

### Desvios da spec (Fase A)
1. **`destinatariosDeMensagem` e `podeReceberMencao` não lançam:** devolvem lista vazia ou `false` e registram `push_destinatarios_indisponiveis` com o motivo
   (falha fechada, RF-5). `assinantesAtivos` lança.
2. **A menção sem `conversation_id` já falha fechada na Fase A** (Q-4, e a T1 pedia o ajuste de `push.handler.test.ts:98`), antes de a Fase B existir.
3. **O CA-8 mora em `push.handler.membro-ativo.test.ts`**, arquivo novo: o `push.handler.test.ts` substitui `web_push` por mock, e o CA-8 exige o
   `enviarPushAoUsuario` real.
4. **A limpeza de endpoint morto filtra também a organização** (`delete().eq("id").eq("organization_id")`): a spec não pedia, e é a doutrina do client admin.
5. **A revogação não falha se a limpeza falhar:** só registra `revogacao_nao_apagou_inscricoes_de_push`. O filtro de membro ativo é a fonte da verdade (§2.5).
6. **Não provado nesta fase:** CA-6 (e2e com receiver HTTPS) e a visibilidade da conversa (CA-1 da Fase B, CA-2 do `agent` que não vê) são da Fase B.

## O que o PR da Fase B mediu e provou (T4; aguardando review)
- **Vermelho antes do código:** 19 casos reprovavam (a Fase A seguia passando, como controle). Os conjuntos esperados são os do CA-1 da spec, para conversa com dono em `own`: setor desligado = dono, manager e viewer (o outro agent sai); setor ligado e conversa de setor a que o viewer não pertence = dono e manager.
- **Sabotagens, todas pegas (6):** `podeVerConversa` sempre verdadeiro (8 casos); menção sem checar a conversa (1); conversa lida sem a organização no filtro (1); revogado contado como ativo (1: a regra já nega papel nulo, então este filtro só alimenta a contagem do log); conversa inexistente liberando (2); contexto fixo ignorando setor e modo (10).
- **Custo por evento (RNF-1):** o teste afirma uma leitura de inscrições, conversa, contexto, vínculos e setores, nenhuma por assinante. **Não medido em volume.**

### Desvios da spec (Fase B)
1. **`assinantesAtivos` saiu**: era da Fase A, e os atores em lote de `carregarAtores` já trazem o papel e quem é membro ativo (papel nulo = não é).
2. **Fica para outro PR:** a **T5** (e2e com receiver HTTPS real, CA-6). A T0 mostrou que é viável, mas o e2e precisa de build, de `NODE_EXTRA_CA_CERTS` no processo do app e de VAPID configurado, e entra em `e2e.yml`. **CA-6 ficou NÃO PROVADO até o #199** (seção abaixo).
3. **O `viewer` recebe o push de mensagem**, porque `fn_can_view_conversation` o deixa ver toda conversa. É o comportamento da regra (RF-6), afirmado em teste.

## O PR da T5 (#199, mergeado em 2026-12-02): CA-6 provado
- **Verde, 2 de 2 (17 s)**, local, contra o banco do `deskcomm-fresh` com o `baseline.sql` aplicado em modo update (0 erros; contagens de dados idênticas antes e depois) e `next build` de produção. Cenário 1 (setor desligado): receiver recebe dono, manager e viewer. Cenário 2 (interruptor ligado, conversa de setor a que o viewer não pertence): dono e manager. O revogado e o outro `agent` não recebem em nenhum.
- **Sabotagem pega, pelo motivo certo:** o handler devolvendo a organização inteira (`visiveis` → `linhas`) reprova os dois cenários (`outroAgent` e `revogado` a mais no primeiro; mais `viewer` no segundo). Revertida, build refeito, spec verde de novo.
- **Segundo servidor do app, e por quê:** `notificacoes-diz-o-que-falta.spec.ts` prova a tela de notificações **sem** VAPID, então VAPID no `.env.e2e` global a quebraria. O servidor de push sobe numa segunda porta (3002), só quando a spec é pedida na linha de comando.
- **Um defeito de configuração meu, pego na primeira rodada:** `vapidSubject()` cai em `NEXT_PUBLIC_APP_URL` quando não há `SUPPORT_EMAIL`, e o `web-push` exige `mailto:`/`https:`; o consumidor lançava antes de enviar. Em produção a URL é HTTPS, então não afeta instalações. Corrigido com `SUPPORT_EMAIL` no servidor de push.
- **Não provado:** entrega a aparelho (FCM, navegador real); custo do segundo `next start` na parte 3 do CI (não medido lá).

## Aprovação
- [x] **Spec aprovada por:** Sciuba, em 2026-12-01 ([review `APPROVED` do PR #159](https://github.com/itConesul/CRMPI/pull/159#pullrequestreview-6138496705), sobre `e294281`; mergeada pelo dono) — implementação liberada, em PR novo para a `develop`, seguindo `04-tarefas.md`
- [x] **Q-1 a Q-7** respondidas e registradas acima (2026-11-30, pelo comentário do Sciuba). **A Q-6 pede uma conversa antes do merge**
