# 02 — Design

**Verificado em:** `cda7136` (2026-11-27); remetentes, produtor e consumidor reconferidos em `a28f695` (2026-11-30); remetentes, rota de inscrição e T3.4 reconferidos em `83b822a` (2026-12-01) · **Comando:** `git rev-parse --short HEAD`

## 1. O que existe hoje (verificado)

| Peça | Onde | Observação |
|---|---|---|
| Handler do push | `lib/notifications/push.handler.ts:110-166` (`webPushInboundHandler`) | Consome `message.received`, `lead.assigned`, `lead.won`, `lead.lost` e `user.mentioned`. Sem `vapidPronto()` devolve `skipped` |
| Push de mensagem | `lib/notifications/push.handler.ts:12-68` (`handleInbound`) | Monta título = rótulo do contato, corpo = `body_preview` (mídia vira "Mídia"), ícone = avatar com URL assinada de 300 s. Envia com **`enviarPushDaOrg(row.organization_id, payload)`** |
| Envio à organização | `lib/notifications/web_push.ts:32-84` (`enviarPushDaOrg`) | `select id, endpoint, p256dh, auth from push_subscriptions where organization_id = $1`. **Não seleciona `user_id`**, não olha papel, visibilidade nem `revoked_at`. Desde o #165, **confere o destino de cada linha** (`endpointPermitido`, `:56`) antes de requisitar |
| Envio a um usuário | `lib/notifications/web_push.ts:86-115` (`enviarPushAoUsuario`) | Filtra por `user_id` e **reusa** `enviarPushDaOrg`. Também não olha `revoked_at` nem papel |
| Corte do texto | `lib/notifications/push_payload.ts:3,31-35` (`PUSH_PAYLOAD_MAX = 140`, `truncar`) | Vale para mensagem e menção |
| Menção: emissor | `app/api/v1/conversations/[id]/notes/route.ts:115-153` (`emitirMencoesDaNota`) | Lê `user_organizations` com `revoked_at is null` e **só `user_id`** (sem `role`); testa cada um com `mencaoAtingeUsuario`; emite `user.mentioned` com `to_user_id` e `body_preview` (140). **Único produtor** do evento |
| Menção: consumidor | `lib/notifications/push.handler.ts:119-131` | Envia a `to_user_id`, sem checar papel nem conversa. Se não há `conversation_id`, o `href` cai na caixa de entrada (há teste: `push.handler.test.ts:98`) |
| Quem lê notas | `app/api/v1/conversations/[id]/notes/route.ts:30,60` (`requireRole("agent")`) | `viewer` não lê nem escreve nota |
| Evento de mensagem | `supabase/baseline.sql:23348-23380` (`fn_emit_message_event`) | Emitido no `INSERT` de `messages` **inbound e não histórico**. Sempre carrega `conversation_id` (coluna `NOT NULL`), `contact_id` e `body_preview` (280). A conversa **não** vai no payload com dono nem setor: lê-se na hora do envio |
| Inscrição | `supabase/baseline.sql:14861-14870` (`push_subscriptions`) | `(organization_id, user_id, endpoint unique, p256dh, auth)`. `user_id` referencia `auth.users` com **`on delete cascade`**, ou seja, só some quando o **usuário** é apagado |
| RLS da inscrição | `supabase/baseline.sql:14877-14892` | Cada pessoa só enxerga e escreve a **própria** linha, e só com papel `viewer`+ **na hora de escrever**. O envio é por `service_role` e ignora isso |
| Rota de inscrição | `app/api/v1/notifications/push/route.ts:41-112` (`PUT`) | `requireRole("viewer")`: **qualquer membro**, inclusive `viewer`, se inscreve. `endpoint: z.string().url()` (`:24`) e, desde o #165, `endpointPermitido` (`:73`) |
| Revogação de membro | `app/api/v1/team/[user_id]/revoke/route.ts:73-76` | `update user_organizations set revoked_at = …` e `audit`. **Não toca** `push_subscriptions`. E usa o client de **sessão** (`createClient`, `:39`) |
| Quem mais toca a inscrição | `git grep push_subscriptions` | Só a rota de inscrição, `web_push.ts` e os tipos gerados. Nenhum gatilho no baseline fora da definição da tabela |
| VAPID | `lib/env.ts:341-342`, `lib/notifications/vapid.ts:3-5`, `setup-kit/install.sh:1684-1685` | Opcional, padrão **vazio**. Sem as chaves o push **não sai** e a rota de inscrição responde 503 |
| Visibilidade de conversa | `supabase/baseline.sql:5522` (`fn_can_view_conversation`) | Só em SQL e **usa `auth.uid()`**: como `service_role` devolve `false` para tudo (medido na spec da T3.4). Não serve a este envio |
| Decisão de visibilidade compartilhada | **na `develop`** desde o #160: `lib/visibilidade/regra.ts` (`podeVerConversa`) e `lib/visibilidade/carregar.ts` (`carregarContexto`, `carregarAtores`). Spec em `docs/specs/sdd/67-t3-4-filtro-de-setor-no-servidor/` | É o que a **Fase B** usa (§2.1) |
| Conferência de destino | `lib/notifications/endpoint-permitido.ts` (`endpointPermitido`, #165); usada na rota de inscrição e no envio. Lista fixa de serviços, mais `PUSH_ENDPOINT_HOSTS_EXTRA` (`lib/env.ts`) | Tem de **sobreviver** à troca do envio (RF-8) |
| Testes que citam o envio atual | `lib/notifications/web_push.test.ts:3,41` importa e chama `enviarPushDaOrg`; `lib/notifications/push.handler.test.ts:16` o substitui por mock | Migram junto com a remoção da função |

Para reproduzir (rode, não confie neste texto):
```bash
git grep -nE "enviarPushDaOrg|enviarPushAoUsuario" -- app lib workers ':!*.test.*'      # 2 remetentes, 2 pontos de uso
git grep -nE "push_subscriptions" -- app lib workers ':!*.test.*' ':!lib/database.types.ts'   # só rota e web_push
grep -nE "push_subscriptions" supabase/baseline.sql                                    # só a definição (14861-14894)
git grep -nE "user\.mentioned" -- app lib workers ':!*.test.*'                          # 1 produtor, 1 consumidor
grep -nE "VAPID" lib/env.ts setup-kit/install.sh                                       # opcional, padrão vazio
```

**Achado fora de escopo, registrado aqui para não se perder (Q-6).** A rota de inscrição valida o `endpoint` só como URL
(`route.ts:21` em `cda7136`). A biblioteca `web-push` 3.6.7 faz **`https.request`** com o `hostname`, a `port` e o `path` do `endpoint`
(`node_modules/web-push/src/web-push-lib.js:347-369`), e o código apaga a linha se a resposta for 404 ou 410
(`web_push.ts:62-65` em `cda7136`). Então **qualquer membro, `viewer` inclusive, faz o servidor enviar um POST HTTPS a qualquer host e
porta**, com o corpo cifrado e os cabeçalhos VAPID. É SSRF cego e limitado a HTTPS e a instalações com push ligado. **Não é
corrigido aqui**; a correção (aceitar só os serviços de push conhecidos) fica fora desta spec; como registrá-la é a conversa da Q-6 (o dono a trata em particular, antes do merge).

**Atualização (`83b822a`, 2026-12-01).** O parágrafo acima descreve o código de `cda7136`. Depois disso o #165 entrou na
`develop`: a rota de inscrição e o envio passaram a conferir o destino (`endpointPermitido`). Se isso encerra a Q-6 é decisão
do dono; esta edição não a dá por encerrada.

**NÃO VERIFICADO:**
- **Nenhum push foi disparado.** Tudo acima é leitura de código e de baseline; não há VAPID neste ambiente.
- Que **nenhum outro caminho** apague a inscrição na revogação além do que a busca acima mostra (a busca cobre `app`, `lib`,
  `workers` e o baseline; não cobre funções criadas fora do repositório).
- Que um navegador **entregue de fato** o push a um endpoint de ex-membro (o serviço de push do navegador pode ter expirado
  a inscrição). O defeito é do **servidor** enviar; a entrega final não foi observada.
- O custo por evento (RNF-1) em volume. Os números são de desenho.
- Que um **receiver HTTPS local** consiga fazer o papel do serviço de push no ambiente de e2e (T0): o `web-push` só fala
  HTTPS, então exige um certificado que o processo do app confie.

## 2. Decisão de design

**Nenhuma função de envio aceita "só a organização".** Hoje `enviarPushDaOrg` é a única forma de enviar a vários, e foi isso
que tornou o defeito fácil de cometer. O envio passa a receber **a lista de assinantes já decidida** (`enviarPushAosAssinantes`),
e quem decide a lista é um módulo próprio de destinatários.

**A conferência de destino do #165 vai junto (RF-8).** Hoje ela mora dentro de `enviarPushDaOrg`, a função que sai.
`enviarPushAosAssinantes` a mantém, por linha, **no envio** (há linhas gravadas antes da regra):
`endpointPermitido(a.endpoint, env.PUSH_ENDPOINT_HOSTS_EXTRA)`; recusada, não requisita, não apaga e registra
`web_push_endpoint_recusado` com hostname, `organizationId` e `subscriptionId`. É por causa desse log que a função recebe o
`organizationId` **junto da lista**. `enviarPushAoUsuario` passa a chamá-la direto, sem o client montado à mão de hoje.

### 2.1 Duas fases, dois PRs (Q-2)
- **Fase A, sem usar a visibilidade:** **membro ativo**. Fecha o D3 (revogado) e dá o papel a quem precisa (a menção exige
  `agent`+). Fecha o defeito sem depender de mais nada.
- **Fase B, sobre o código da T3.4 (já na `develop`, #160):** **visibilidade da conversa**. Fecha o D1 e a parte conversa do D2. Usa
  `carregarContexto(db, organizationId)`, `carregarAtores(db, organizationId, userIds)` e
  `podeVerConversa(ator, contexto, { assignedToUserId, departmentId })`. `carregarContexto` **lança** em erro ou linha ausente:
  o chamador captura e não envia (RF-5).

A divisão importa porque o D3 é um defeito real **hoje**, que não precisa esperar a decisão de visibilidade.

### 2.2 O módulo de destinatários (`lib/notifications/destinatarios.ts`, a criar)
1. **Listar assinantes** da organização **com `user_id`** (a consulta de hoje não o traz).
2. **Membros ativos, em lote:** `user_organizations` com `organization_id`, `revoked_at is null` e `user_id in (…)`,
   trazendo o `role`. Quem não está no resultado **não recebe**.
3. **Fase B, mensagem:** ler **uma vez** a conversa (`assigned_to_user_id`, `department_id`, com `organization_id` no filtro),
   o contexto (`carregarContexto`) e os atores (`carregarAtores`, em lote), e ficar só com quem `podeVerConversa`.
4. **Menção:** o destinatário é um usuário. Exige membro ativo, papel `agent`+ e (Fase B) ver a conversa.

O estado é lido **na hora do envio** (o evento pode ter sido emitido antes de a conversa mudar de dono ou de setor): vale a
situação de agora.

### 2.3 O que o handler faz com cada resultado
| Situação | Resultado |
|---|---|
| Assinante de membro ativo que vê a conversa | **envia** |
| Membro revogado, ou ausente de `user_organizations` | não envia (RF-3) |
| Ativo, mas não vê a conversa | não envia (RF-1) |
| Menção a `viewer`, ou a quem não vê a conversa | não envia (RF-2) |
| Conversa inexistente, falha de leitura, ator sem papel | **não envia nada** e registra o motivo (RF-5) |
| `user.mentioned` **sem** `conversation_id` | **não envia** (fecha, em vez de cair na caixa de entrada; muda um teste, Q-4) |

### 2.4 O emissor da menção (RF-4)
`emitirMencoesDaNota` passa a ler `user_id, role` e a ignorar quem não tem papel `agent`+. Isso também corta chamadas a
`auth.admin.getUserById` (hoje uma por membro). O consumidor **repete** a checagem: o evento pode vir de um emissor futuro, e
o filtro em um só lado é o defeito que esta spec existe para corrigir.

### 2.5 A revogação (RF-7)
`team/[user_id]/revoke` apaga `push_subscriptions` daquele `user_id` **naquela organização**. O filtro de RF-3 continua sendo
a fonte da verdade (limpeza sozinha deixaria uma janela e não cobriria rebaixamento de papel). Efeito colateral aceito: quem
for reativado precisa assinar de novo (Q-3).

**O `delete` tem de usar o client ADMIN, e isto foi medido** (2026-11-30, banco local de desenvolvimento, transação com
`rollback`; reproduz o que o Sciuba mediu num `pgvector/pgvector:pg15` descartável). A rota `revoke` usa o client de
**sessão**, e a policy `push_subscriptions_own` é `for all` com `user_id = auth.uid()` (`supabase/baseline.sql:14877-14892`).
Com o JWT de um `admin`, `delete from push_subscriptions where organization_id = … and user_id = <membro>` apaga **0 linhas,
sem erro**, e a inscrição do membro permanece; o mesmo `delete` como `service_role` apaga **1**. Ou seja: um desenho que só
dissesse "apaga as inscrições" passaria na revisão, passaria num teste com cliente falso e **não faria nada** em produção, o
que é pior que não ter a limpeza, porque o `.changes/` diria que ela existe. Então: o `delete` usa `createAdminClient()` e
filtra **explicitamente** `organization_id` (o do `requireRole`, de fonte confiável, nunca do body) e `user_id` (o do caminho, o
mesmo que a rota já usa no `update` de `user_organizations`). É o uso de client admin em handler de requisição que o
`CLAUDE.md` condiciona a filtrar `organization_id` à mão (anti-pattern 10); o filtro está no desenho, e o CA-4 o vigia.

### 2.6 Log
Uma linha estruturada por evento, **só com ids e contagens**: `{ evento, assinantes, ativos, visiveis, enviados, motivo? }`.
Nunca o texto da mensagem nem da nota.

### Alternativas recusadas
| Alternativa | Por que não |
|---|---|
| Mandar a quem não vê um aviso **genérico** ("Nova mensagem"), sem o texto | Quem não pode abrir a conversa não ganha nada com o aviso, e o aviso diz que existe conversa e quando (e vira ruído). É a **Q-1**; a recomendação é filtrar |
| Só apagar a inscrição na revogação, sem filtro | Deixa uma janela, não cobre rebaixamento de papel nem mudança de setor, e depende de a limpeza nunca falhar |
| Gravar os destinatários no evento, na hora em que ele nasce | Fica velho quando a conversa muda de dono; exigiria schema |
| Filtrar só no consumidor, ou só no emissor | Um lado só reabre o defeito quando surgir um segundo emissor ou consumidor |
| "Avisar só o dono" (menos ruído) | É regra de produto nova, fora de escopo (RF-6) |
| Esperar a T3.4 para tudo | Adia o D3, que não depende dela |

## 3. Contratos
Os **nomes são proposta**; os arquivos são **a criar** ou **a alterar** (marcados).

```ts
// lib/notifications/web_push.ts (a alterar): some o envio "à organização"
export type Assinante = { id: string; userId: string; endpoint: string; p256dh: string; auth: string };
export async function enviarPushAosAssinantes(
  organizationId: string, assinantes: readonly Assinante[], payload: PushPayload, admin?: AdminLike,
): Promise<{ sent: number; gone: number }>;      // nenhuma função aceita SÓ o organizationId; confere o destino (RF-8)

// lib/notifications/destinatarios.ts (a criar) — recebe o client por parâmetro
export async function assinantesAtivos(
  db: SupabaseClientLike, organizationId: string,
): Promise<{ assinante: Assinante; papel: Role }[]>;                       // Fase A

export async function destinatariosDeMensagem(
  db: SupabaseClientLike, i: { organizationId: string; conversationId: string },
): Promise<Assinante[]>;                                                   // Fase A (ativos) + Fase B (visíveis)

export async function podeReceberMencao(
  db: SupabaseClientLike, i: { organizationId: string; conversationId: string | null; toUserId: string },
): Promise<boolean>;                                                       // ativo + agent+ + (Fase B) vê

// lib/notifications/push.handler.ts (a alterar): handleInbound e user.mentioned usam os dois acima
// app/api/v1/team/[user_id]/revoke/route.ts (a alterar): apaga as inscrições do usuário na organização, com o client ADMIN (a sessão apaga 0 linhas)
// app/api/v1/conversations/[id]/notes/route.ts (a alterar): emissor lê role e ignora quem não é agent+
```

## 4. Dados
**Nenhuma mudança de schema, RLS, API pública, payload ou tela.** As leituras novas usam tabelas e colunas que já existem
(`user_organizations.role`, `revoked_at`; `conversations.assigned_to_user_id`, `department_id`; `organizations.settings`). A
única escrita nova é o `delete` de `push_subscriptions` na revogação (RF-7), sobre uma tabela que o servidor já escreve, **com o client admin** e `organization_id` e `user_id` explícitos no filtro (§2.5).

## 5. Rastreabilidade
| Requisito | Onde é atendido |
|---|---|
| RF-1 | §2.2 passos 2 e 3; §2.3 |
| RF-2 | §2.2 passo 4; §2.3 |
| RF-3 | §2.2 passo 2; §2.3 |
| RF-4 | §2.4 |
| RF-5 | §2.3 (últimas linhas); §2.6 |
| RF-6 | §2.2 passo 3 (a decisão é a compartilhada, sem regra nova) |
| RF-7 | §2.5 |
| RF-8 | §2 (conferência de destino); §3 |
| RNF-1 | §2.2 (leituras em lote, uma vez por evento) |
| RNF-2 | §3 (`PushPayload` não muda) |

## 6. Living System Checklist
(`docs/doctrine/sistema-vivo.md`) — cada resposta nomeia o artefato concreto.
- **Entrada e saída:** entrada = o evento do `event_log` (`message.received` ou `user.mentioned`), consumido por
  `webPushInboundHandler` (`lib/notifications/push.handler.ts`); saída = Web Push aos assinantes decididos. Consumidor real do
  módulo novo: o próprio handler.
- **Emite atividade/log:** uma linha estruturada por evento, **só ids e contagens** (§2.6). Não grava atividade na linha do tempo.
- **Aparece na tela:** não. O efeito aparece no aparelho de quem **deixa** de receber o aviso indevido.
- **Porta na navegação (`lib/navigation/registry.ts`):** não se aplica (não cria tela).
- **Mecanismo anti-morte:** os testes de CA-1 a CA-3 reprovam o retorno de um envio "à organização", e **nenhuma função de
  envio aceita só o `organizationId`**: reintroduzi-la é um diff visível.
- **Laço de retorno (o que muda quando erra):** falha **fechada** (§2.3): aviso que não chega, nunca aviso a quem não pode ver.
  O log mostra `ativos` e `visiveis`, então "ninguém recebeu" é diagnosticável pelas contagens.
- **Mapa vivo (`docs/architecture/`):** a aresta "decide destinatário" liga o handler de push ao módulo de visibilidade da T3.4
  e a `user_organizations`; entra no PR de código (DoD 13).

## 7. Riscos
| # | Risco | Mitigação |
|---|---|---|
| R-1 | A Fase B depende de `lib/visibilidade/` (T3.4, na `develop` desde o #160): mudança de assinatura ou de regra ali muda quem recebe | A decisão é a compartilhada (RF-6); o CA-1 fixa o conjunto esperado e reprova se ele mudar |
| R-2 | Quem hoje recebe push de conversa que **não vê** deixa de receber (inclusive um `agent` em modo `own` com a configuração de hoje, sem o isolamento por setor ligado) | É a correção pretendida e **muda o que o operador percebe**: vai em fragmento de `.changes/` (Q-5) |
| R-3 | Latência do handler por evento (três leituras mais as inscrições) | RNF-1: leituras em lote, uma vez por evento. **Não medido em volume** |
| R-4 | Quem for reativado perde as inscrições e não percebe | Texto do fragmento e da tela de reativação; reassinar é uma ação do navegador (Q-3) |
| R-5 | O emissor da menção deixa de avisar um `agent` que, por engano, perdeu papel | Fail-closed é a intenção; o log do consumidor mostra o motivo |
| R-6 | Ninguém ser avisado de mensagem **sem dono** em modo `own` | É o comportamento da regra (RF-6): `fn_can_view_conversation` devolve `true` a `viewer`, `manager` e `admin` em **qualquer** `visibility_mode`; num `agent` que não é dono, `own` nega e `own_and_unassigned` só libera conversa sem dono. Então conversa **sem dono** em `own` é visível a `viewer`, `manager` e `admin`, **não** só a `manager`+, e o `viewer` **recebe** o push dela, com texto e nome do contato (com o interruptor de setor ligado, só se a conversa não tem setor ou é de um setor dele). **Platform admin:** o SQL o libera, e `lib/visibilidade/regra.ts` **não tem esse ator**, por limite declarado no próprio arquivo. O push decide pelo papel do vínculo ativo na organização; a diferença é para o lado restritivo (pode deixar de avisar quem o banco deixaria ver). Se o dono do produto quiser outra regra, é decisão de produto, fora desta spec |
