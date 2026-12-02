# 03 — Testes e provas

## Matriz de aceite
| Critério | Prova | Tipo | Arquivo / comando | Evidência |
|---|---|---|---|---|
| CA-1 | 5 assinantes (dono da conversa, outro `agent` em `own`, `manager`, `viewer`, membro **revogado**): o conjunto devolvido por `destinatariosDeMensagem` é exatamente o de quem vê **e** está ativo, **para a conversa com dono em `own`**. Esperado: **Fase A** (só ativos) = dono, outro `agent`, `manager`, `viewer`. **Fase B, interruptor desligado** = dono, `manager`, `viewer`. **Fase B, interruptor ligado**, conversa sem setor = o mesmo; conversa de um setor a que o `viewer` não pertence = dono e `manager`. O revogado não está em nenhum. O `viewer` **recebe** (é o que a regra de hoje faz) e o teste o afirma, para que ninguém o "conserte" sem decisão de produto. O handler envia **só** a esse conjunto | unit com cliente falso | `lib/notifications/destinatarios.test.ts` (a criar), `lib/notifications/push.handler.test.ts` (existe) | `destinatarios.test.ts` e `push.handler.test.ts` (Fase A #189, Fase B #191); e2e com receiver HTTPS no #199. Sabotagens em `05-revisao.md` |
| CA-2 | Menção a `viewer` → zero envios; a `agent` que **não** vê a conversa → zero (Fase B); a `agent` que vê → um envio; a membro revogado → zero | unit | `lib/notifications/destinatarios.test.ts`, `lib/notifications/push.handler.test.ts` | `destinatarios.test.ts` e `push.handler.test.ts` (#189, #191) |
| CA-3 | `emitirMencoesDaNota` não chama a RPC de emissão para `viewer`, e continua chamando para `agent`+ ativo. O teste falha se o emissor voltar a ler só `user_id` | unit com cliente falso | `app/api/v1/conversations/[id]/notes/route.test.ts` (**não existe, a criar**) | `app/api/v1/conversations/[id]/notes/route.test.ts` (#189) |
| CA-4 | A revogação apaga as inscrições do usuário **na organização revogada** e **não** as da mesma pessoa em outra organização, nem as de outro usuário, **e o faz com o client admin**. (a) **Unit com DOIS clientes falsos distintos**, o de sessão e o admin: o de sessão, ao receber `from("push_subscriptions")`, devolve **0 linhas sem erro** (é o que a RLS faz); o admin registra o `delete`. O teste afirma que o `delete` foi **no admin**, com `eq(organization_id)` e `eq(user_id)`, e que o de sessão **nunca** tocou `push_subscriptions`. Um cliente falso único passaria com o defeito e **não vale**. (b) **Invariante de banco** que prova a premissa: como `authenticated` (JWT do `admin`), `delete` da inscrição de outro membro apaga **0** linhas; como `service_role`, **1**. Se a policy mudar e a sessão passar a bastar, o invariante avisa que o desenho pode simplificar | (a) unit com cliente falso duplo; (b) invariante (`pnpm test:db`) | (a) `app/api/v1/team/[user_id]/revoke/route.test.ts` (**não existe, a criar**); (b) `tests/invariants/push-revogacao-apaga-inscricao.test.ts` (**a criar**) | `app/api/v1/team/[user_id]/revoke/route.test.ts` (dois clientes falsos) e `tests/invariants/push-revogacao-apaga-inscricao.test.ts` (banco, check `invariants` do CI) (#189) |
| CA-5 | Conversa inexistente; erro de leitura da conversa, do contexto, dos atores ou dos membros; ator sem papel: **zero** envios, e o log tem ids e contagens, **nunca** o texto da mensagem nem da nota (o teste procura o `body_preview` no que o logger recebeu) | unit | `lib/notifications/destinatarios.test.ts`, `lib/notifications/push.handler.test.ts` | `destinatarios.test.ts` e `push.handler.test.ts` (#189, #191) |
| CA-6 | Contra um **receiver HTTPS real** (o serviço de push de mentira), os `endpoint`s que recebem a requisição são **exatamente** os de CA-1, e o do revogado não recebe. O `host:porta` do receiver tem de estar em `PUSH_ENDPOINT_HOSTS_EXTRA` **no processo que envia** (e no que recebe a inscrição, se a spec assinar pela rota); sem isso o #165 recusa o destino e o teste não receberia nada | e2e (dreno do `event_log`) | `tests/e2e/push-so-para-quem-pode-ver.spec.ts` (a criar; **viável só se a T0 passar**) | `tests/e2e/push-so-para-quem-pode-ver.spec.ts` (#199): 2 cenários verdes (setor desligado: dono, manager, viewer; ligado, conversa de setor: dono e manager); sabotagem pega (receiver recebeu `outroAgent` e `revogado`, e no segundo `viewer`) |
| CA-7 | O JSON do payload enviado é **idêntico** ao de hoje (mesmas chaves, mesmo corte em 140) para mensagem e para menção | unit | `lib/notifications/push_payload.test.ts` (existe), `lib/notifications/push.handler.test.ts` | `push.handler.test.ts` e `push_payload.test.ts` (#189) |
| CA-8 | Para cada um de `lead.assigned`, `lead.won` e `lead.lost`: com o destinatário (`to_user_id` ou dono do lead) **revogado** ou ausente de `user_organizations`, o handler faz **zero** envios (`webpush.sendNotification` não é chamado); com ele ativo, **um**. `enviarPushAoUsuario` testada também **direto**, porque é ela que carrega a checagem de membro ativo | unit com cliente falso | `lib/notifications/push.handler.test.ts` (existe), `lib/notifications/web_push.test.ts` (existe, do #165; a ampliar) | `push.handler.membro-ativo.test.ts` e `web_push.test.ts` (#189) |
| CA-9 | O caso que já existe ("envio de push confere o destino gravado") passa a chamar `enviarPushAosAssinantes`, mantendo **todas** as afirmações: um envio só, ao válido; recusado não requisitado nem apagado; log com hostname e ids, sem o caminho. Somar o caso do host escrito em `PUSH_ENDPOINT_HOSTS_EXTRA`, que **é** requisitado | unit com cliente falso | `lib/notifications/web_push.test.ts` (existe; a migrar) | `web_push.test.ts` (#189) |

Tipos: `unit` (`pnpm test:unit`, **sem caminho**) · `e2e` (`pnpm test:e2e`, com o dev server) · `revisão`.

**Testes existentes que migram (remoção de `enviarPushDaOrg`).** `web_push.test.ts` importa e chama a função (CA-9), e
`push.handler.test.ts:16` a substitui por mock. Os dois passam a usar `enviarPushAosAssinantes`. Nenhuma afirmação sobre o
destino recusado pode sumir na migração, e o PR de código diz isso.

**Mudança num teste existente (Q-4).** `push.handler.test.ts:98` ("sem conversation_id cai na caixa de entrada") afirma o
comportamento que esta spec **remove** (menção sem `conversation_id` deixa de enviar). O teste passa a afirmar o contrário
(`skipped`, sem envio) e isso **tem de estar dito no PR de código**, não escondido num diff de teste.

## O que esta spec NÃO prova
- **Entrega a aparelho.** Nenhum teste aqui prova que um navegador exibiu o aviso. CA-6 prova o que o **servidor** pediu ao
  serviço de push, não o que o serviço entregou.
- **Volume.** O custo por evento (RNF-1) é de desenho; nenhum teste mede latência com milhares de inscrições.
- **A regra de destino em si** (#165, Q-6): esta spec prova que ela **sobrevive** à troca do envio (CA-9), não que a lista é
  suficiente; o receiver de CA-6 é um destino permitido por `PUSH_ENDPOINT_HOSTS_EXTRA` no ambiente de teste.

## Sabotagem (o teste vigia?)
Cada teste é visto **vermelho pelo motivo certo** antes do código, e **sabotado** depois:
- **CA-1 (Fase A):** remover o filtro `revoked_at is null` de `assinantesAtivos` → o assinante revogado aparece e o teste reprova.
- **CA-1 (Fase B):** trocar `podeVerConversa` por `() => true` → o `agent` em `own` que não é dono aparece.
- **CA-1 (anti-retorno):** reintroduzir um envio que recebe só o `organizationId` (a função antiga) → o teste que lê a
  assinatura de `web_push.ts` (nenhum export aceita só a organização) reprova.
- **CA-2:** retirar a checagem de papel do consumidor, deixando só a do emissor → o `viewer` mencionado recebe e o teste reprova.
- **CA-3:** o emissor volta a ler só `user_id` → o `viewer` recebe a RPC e o teste reprova.
- **CA-4:** o `delete` perde o filtro de `organization_id` → apaga a inscrição da outra organização e o teste reprova.
- **CA-4 (client):** a rota volta a usar o client de **sessão** para o `delete` → o cliente falso de sessão recebe `from("push_subscriptions")` e o teste reprova, mesmo que o resultado final do mock "pareça" apagar. É exatamente o defeito que um cliente falso único deixaria passar.
- **CA-5:** trocar falha fechada por "na dúvida, envia" → zero envios deixa de valer e o teste reprova.
- **CA-8:** `enviarPushAoUsuario` volta a listar só por `organization_id` e `user_id`, sem conferir `revoked_at is null` → o dono
  revogado recebe o `lead.won` e o teste reprova (um teste por evento, para que a sabotagem pegue os três).
- **CA-6:** o handler volta a enviar à organização inteira → o receiver recebe o endpoint do revogado e a spec reprova.
- **CA-9:** tirar a chamada de `endpointPermitido` de `enviarPushAosAssinantes` → o endpoint fora da lista é requisitado e o
  teste reprova.

## Prova do alvo (medição, não teste)
Antes do PR de código, na T0: registrar se um receiver HTTPS local consegue fazer o papel do serviço de push (o `web-push` só
fala HTTPS; o processo do app precisa confiar no certificado, por exemplo via `NODE_EXTRA_CA_CERTS`). **Se não passar,** CA-6 sai
desta tarefa e fica registrada como **NÃO PROVADO** em `05-revisao.md`, em vez de um mock que finge a prova (o e2e do repo
sobe receivers HTTP reais, ver `tests/e2e/vps-webhook-outbound-ssrf.spec.ts`; o padrão HTTPS é novo).

## Gates antes do PR de código
- [ ] `pnpm typecheck`
- [ ] `pnpm lint`
- [ ] `pnpm test:unit` (suíte inteira, **rodapé conferido** contra `grep FAIL`, ver `CLAUDE.md`)
- [ ] `pnpm test:e2e` na spec nova, se a T0 passar (porta própria se a 3001 estiver ocupada)
- [ ] `pnpm release:conferir` (esta tarefa **traz** fragmento `nada_mudou` com `corrigido`: muda quem recebe aviso)
