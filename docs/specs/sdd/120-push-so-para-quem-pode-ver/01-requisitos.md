# 01 — Requisitos

## Problema
Três defeitos no destinatário do push, todos **lidos no código** em `cda7136`. **Nenhum push foi disparado** (não há chaves
VAPID neste ambiente); o que está abaixo é o que o código faz, não o que um aparelho recebeu.

| # | Defeito | Onde |
|---|---|---|
| **D1** | `message.received` vai a **toda inscrição da organização**, de qualquer papel e departamento, com o nome e a foto do contato e o **texto da mensagem cortado em 140**. Não há filtro de papel, de atribuição nem de visibilidade da conversa. É o maior vazamento de setor que a T3.2 da #67 achou, e **não passa por RLS** (o envio usa client admin) | `lib/notifications/push.handler.ts:12-68`, `lib/notifications/web_push.ts:32-84` |
| **D2** | `user.mentioned` leva **140 caracteres da nota interna** à pessoa mencionada **sem checar** que ela lê notas (`agent`+) nem que vê a conversa. O emissor lê **todos** os membros ativos, sem papel (é a #120) | `app/api/v1/conversations/[id]/notes/route.ts:115-153`, `lib/notifications/push.handler.ts:119-131` |
| **D3** | **Membro revogado continua recebendo.** Nenhum dos dois remetentes confere `user_organizations.revoked_at`, e a revogação **só grava `revoked_at`**: nada apaga a inscrição (a FK apaga a linha só quando o **usuário** é apagado). O aparelho de um ex-membro segue recebendo o texto de toda mensagem nova | `lib/notifications/web_push.ts:32-115`, `app/api/v1/team/[user_id]/revoke/route.ts:73-76`, `supabase/baseline.sql:14861-14870` |

**Alcance.** As chaves `VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY` são **opcionais** (`lib/env.ts:341-342`, padrão vazio) e o
instalador as grava vazias (`setup-kit/install.sh:1684-1685`). Sem elas o handler devolve `skipped` e a rota de inscrição
responde 503. Então o defeito existe **só** onde o operador configurou o push **e** a equipe assinou.

## Requisitos
Cada requisito aponta para o defeito que o originou ou para a decisão do dono.

| ID | Requisito | Origem |
|---|---|---|
| RF-1 | O push de `message.received` só é enviado a assinante cujo usuário é **membro ativo** (`revoked_at is null`) **e** vê a conversa, segundo a decisão de visibilidade compartilhada da T3.4 da #67 | D1, D3; Q-5 do dono (push antes da T3.5) |
| RF-2 | O push de `user.mentioned` só é enviado se o destinatário é **membro ativo**, tem papel **`agent` ou acima** (lê notas) **e** vê a conversa citada | D2, D3; #120 |
| RF-3 | **Nenhum** push (`message.received`, `user.mentioned`, `lead.*`) vai a membro revogado | D3 |
| RF-4 | O emissor da menção **não cria** o evento `user.mentioned` para quem não lê notas (defesa em profundidade: o consumidor **também** confere) | D2 |
| RF-5 | **Falha fechada:** se a conversa, o ator ou o contexto de visibilidade não puder ser lido, **nada é enviado** e o motivo vai para o log estruturado (só ids e contagens, nunca o texto) | princípio de `fn_can_view_conversation` (papel ausente nega) |
| RF-6 | O conjunto de quem recebe é **exatamente** o de `podeVerConversa`: esta spec **não** inventa regra de produto (por exemplo "avisar só o dono") | escopo: é correção de segurança |
| RF-7 | A revogação de membro **apaga** as inscrições de push dele na organização (higiene e retenção de dado pessoal: o `endpoint` é um identificador do aparelho); o filtro de RF-3 continua valendo sozinho. **O `delete` roda com o client admin** (`organization_id` resolvido do cookie por `requireRole`, nunca do body, e `user_id` do caminho): a rota hoje usa o client de **sessão**, e a policy `push_subscriptions_own` (`user_id = auth.uid()`) faz o `admin` apagar **0 linhas, sem erro** (medido, `02-design.md` §2.5) | D3 (ver Q-3) |
| RF-8 | A troca do envio **preserva a conferência de destino** que o #165 pôs em `enviarPushDaOrg`: `enviarPushAosAssinantes` só requisita `endpoint` aceito por `endpointPermitido(endpoint, env.PUSH_ENDPOINT_HOSTS_EXTRA)`. A linha recusada **não gera requisição**, **não é apagada**, e o log leva só o hostname, `organizationId` e `subscriptionId` | não regredir o #165 |
| RNF-1 | Custo por evento limitado: **uma** leitura da conversa, **uma** do contexto da organização e **uma em lote** dos atores, mais a lista de inscrições. Sem consulta por assinante | evitar N+1; `message.received` é o evento mais frequente do sistema |
| RNF-2 | O formato do payload (`title`, `body`, `tag`, `href`, `icon`) **não muda**, e o nome e a foto do contato só chegam a quem vê a conversa (porque só esses recebem) | decisão de não mudar contrato com o service worker |

## Critérios de aceite
A prova de cada um está em [`03-testes.md`](03-testes.md).

| ID | Critério | Cobre |
|---|---|---|
| CA-1 | Com 5 inscritos (dono da conversa, outro `agent` em modo `own`, `manager`, `viewer`, membro **revogado**), o push de `message.received` chega **só** a quem vê a conversa e está ativo. **O `viewer` recebe, com o texto e o nome do contato**: o banco o deixa ver toda conversa (`fn_can_view_conversation`), e RF-6 proíbe inventar regra. Conjunto esperado, para uma conversa **com dono** em `own`: **Fase A** (só ativos): dono, outro `agent`, `manager`, `viewer`. **Fase B, interruptor de setor desligado** (padrão): dono, `manager`, `viewer`. **Fase B, interruptor ligado**, conversa **sem** setor: igual ao desligado; conversa **de um setor** a que o `viewer` não pertence: dono e `manager` (o `viewer` sai). O revogado não está em nenhum | RF-1, RF-3, RF-6 |
| CA-2 | Mencionar um `viewer`, ou um `agent` que não vê a conversa, **não** gera push; um `agent` que vê gera | RF-2 |
| CA-3 | O emissor não grava `user.mentioned` para `viewer` | RF-4 |
| CA-4 | Revogar o membro apaga as inscrições dele naquela organização e **não** as de outra organização; **o `delete` usa o client admin**: com o client de sessão a inscrição permanece, e o teste reprova | RF-7 |
| CA-5 | Conversa inexistente, falha de leitura ou ator sem papel: **zero** envios e um log sem texto de mensagem | RF-5 |
| CA-6 | Contra um **receiver HTTPS real**, os endpoints que recebem a requisição são exatamente os de CA-1 | RF-1, RF-3 |
| CA-7 | O JSON do payload enviado a quem recebe é **idêntico** ao de hoje (mesmas chaves e mesma regra de corte em 140) | RNF-2 |
| CA-8 | `lead.assigned`, `lead.won` e `lead.lost` para um **membro revogado** (ou ausente de `user_organizations`) geram **zero** envios, pelo caminho de `enviarPushAoUsuario`; para membro ativo, **um** | RF-3 |
| CA-9 | Com um assinante **de membro ativo que vê a conversa** cujo `endpoint` está fora da lista, `enviarPushAosAssinantes` **não** o requisita nem o apaga, registra `web_push_endpoint_recusado` sem o caminho da URL, e envia aos válidos; um host escrito em `PUSH_ENDPOINT_HOSTS_EXTRA` é requisitado | RF-8 |

## Fora de escopo
- **Mudar quem recebe além de "quem pode ver"** (por exemplo, avisar só o dono): é decisão de produto.
- **Mudar a regra do destino da inscrição (`endpoint`)**: ver "Achado fora de escopo" em `02-design.md` §1. O #165 já a
  aplica na `develop`, e esta spec só a **preserva** (RF-8). Q-6: o dono a trata em particular e conversa antes do merge.
- `lead.assigned`, `lead.won`, `lead.lost`: vão a **um** usuário (o dono ou o atribuído), com o título do lead. A única mudança
  aqui é RF-3 (membro revogado), **provada em CA-8**.
- A notificação **dentro do app** (`emit.ts`, `deliver.ts`): passa pela RLS (Realtime), que já filtra por visibilidade.
- A UX de assinar o push, e o canal de e-mail da #128.
- O interruptor de setor e a RLS (T4b): quando ele for ligado, esta spec já usa a decisão compartilhada, sem mudar.

## Perguntas em aberto
As perguntas Q-1 a Q-7 estão em [`05-revisao.md`](05-revisao.md), cada uma com recomendação. As que bloqueiam o design:
**Q-1** (filtrar o destinatário ou mandar o aviso sem o texto?) e **Q-2** (dois PRs, com o filtro de membro ativo primeiro?).
