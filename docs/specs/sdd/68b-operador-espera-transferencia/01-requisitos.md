# 01 — Requisitos

## Contexto
A #68 pede três coisas além da distribuição (spec A): o operador alterna **Online/Offline** para entrar e sair
da roleta; a lista mostra **há quanto tempo o cliente espera** (verde < 5 min, amarelo 5–15, vermelho > 15);
e a conversa pode ser **transferida para um colega ou para um setor**, com motivo registrado na timeline.

**Decisões de 2026-12-17 (dono do produto, comentário no PR #311) entram aqui:** a espera conta só o expediente
(DT-03), a nota é obrigatória em toda transferência (altera a DT-02), o gerente escolhe setor só entre as unidades a que
tem acesso, e os interruptores `department_isolation` e `unit_access` ficam ligados no piloto. Os requisitos RF-07,
RF-11 a RF-14 e RF-17 e os critérios CA-06, CA-08, CA-10, CA-15, CA-16 e CA-18 a CA-20 trazem essas decisões.

A medição em `14209ed` mostrou que o texto da issue está desatualizado em um ponto e revelou dois buracos:

- **O motivo da transferência já vai para a timeline** (`app/api/v1/conversations/[id]/transfer/route.ts`,
  `registrarTrocaDeComando`). Não há o que construir; falta provar.
- **O `agent` não consegue ficar Online.** O único interruptor de disponibilidade da interface é o da aba
  Equipe, visível só a gerente (`app/app/team/_components/AttendantsClient.tsx`, `canManage`). O próprio
  `app/app/team/page.tsx` registra: "não há tela para isso". Sem isso, o rodízio da spec A não tem para quem
  entregar, a menos que um gerente ligue cada pessoa.
- **O "Aguardando" da lista não sabe se já foi respondido.** `waitingLabel` em
  `components/inbox/ConversationListItem.tsx` usa `last_inbound_at ?? created_at` e só aparece na aba Fila
  (`queuePosition`). Não olha `last_outbound_at` e não tem cor.

## Objetivo
O atendente controla a própria presença, enxerga quem está esperando há mais tempo, e um gerente consegue
mandar a conversa para o setor certo.

## Não-objetivos
- Detector de inatividade (auto-offline por falta de mouse/teclado). Ver Q-3.
- Mudar a regra de quem recebe a conversa (spec A) ou o heartbeat (PR #310).
- Transferir para setor por **atendente** (`agent`): continua só gerente e administrador (Q-1, regra B de #67).
- Notificar o setor de destino além do que a distribuição já faz.
- Relatório de TME (tempo médio de espera) ou histórico de espera por atendente (`fn_attendant_metrics`).
- Mudar o modo de distribuição, a capacidade ou o expediente.
- Expediente **por departamento**: não existe. Onde a DT-03 diz "expediente do departamento" vale o **da organização**
  (`organizations.settings.business_hours`), pela nota da própria DT-03. Quando o expediente por departamento existir,
  entra primeiro em `docs/produto/decisoes-transversais.md`.

## Requisitos
| ID | Requisito | Origem |
|---|---|---|
| RF-01 | Todo usuário `agent` ou superior liga e desliga a **própria** disponibilidade, de qualquer tela do app. | #68: "Operador alterna Online/Offline" |
| RF-02 | O controle mostra o estado real: **Online** só com `is_available` e sinal de vida dentro de 15 min; senão **Offline**. | acréscimo: é o mesmo critério do roteador (`isHeartbeatStale`) |
| RF-03 | Ligar põe a pessoa no rodízio; desligar a tira. As conversas que ela já tem continuam com ela. | #68 |
| RF-04 | Se a gravação falha, o controle volta ao estado anterior e diz o que aconteceu. | acréscimo: sem isso a tela mente sobre estar no rodízio |
| RF-05 | `viewer` e acompanhamento de suporte não veem o controle. | acréscimo: a rota recusa os dois |
| RF-06 | Uma conversa **espera resposta** quando está aberta e tem mensagem do cliente sem resposta posterior: `last_inbound_at` preenchido e (`last_outbound_at` vazio ou anterior). Calculado, sem coluna nova. | #68 + DIRC "Calcular" |
| RF-07 | A lista mostra, nas conversas que esperam, o tempo e a cor: verde abaixo de 5 min, amarelo de 5 a 15, vermelho acima de 15. **Os minutos e a cor contam só o expediente da organização** (fora dele o relógio para), e ao lado aparece o **tempo corrido** (ex.: amarelo, "62 h corridas"). Sem expediente configurado, ou com a leitura dele falhando, o tempo útil é igual ao corrido. A cor nunca é a única informação: o tempo aparece em texto. | #68 + DT-03 (dono, 2026-12-17) |
| RF-08 | Ao responder, o indicador some sem recarregar a página. | #68, aceite (2): "o badge some na hora" |
| RF-09 | Sem ação do usuário, o tempo e a cor se atualizam ao longo do tempo. | acréscimo |
| RF-10 | Conversa que a IA atende (sem humano no comando) não entra na conta de espera. | acréscimo: o cliente espera o robô, não uma pessoa. Q-4 |
| RF-11 | Transferir para colega **exige nota** (o campo `reason` deixa de ser opcional), e a nota aparece na timeline da conversa. Muda o comportamento de hoje, em que o motivo é opcional. | #68 (já existe) + DT-02 alterada (dono, 2026-12-17) |
| RF-12 | Com `unit_access` ativo, o gerente só pode transferir entre setores ativos dentro do seu alcance na origem e no destino, na mesma unidade. O administrador pode transferir entre unidades da mesma organização. Setores sem unidade ficam restritos ao administrador nesse modo. Com `unit_access` desligado, a transferência por setor fica indisponível (Q-6). O setor de destino passa a determinar o escopo efetivo da conversa, das mensagens e dos anexos, conforme a hierarquia vigente. O funil de entrada registra a origem e não concede acesso por si só após a transferência. A conversa fica sem dono e segue ao rodízio do destino. | #68, DT-01 e DT-02 |
| RF-13 | A transferência para setor só é oferecida, e a rota só a aceita, com o interruptor **`department_isolation`** ligado. No piloto ele fica ligado, junto com `unit_access` (dono, 2026-12-17). | acréscimo: desligado, vale o departamento do número (`lib/routing/eligibles.ts:47`) e a troca não mudaria quem recebe |
| RF-14 | A transferência para setor persiste a nota obrigatória na timeline e o registro de auditoria na mesma transação que muda o setor. Qualquer falha desfaz a operação. | #68 |
| RF-15 | Quando o rodízio não tem atendente elegível no destino, a conversa espera na fila. A tela avisa antes de confirmar com base no mesmo cálculo de elegibilidade do rodízio. | spec A, RF-03 |
| RF-17 | O diálogo avisa antes de confirmar quando um destino autorizado tira a conversa da vista de quem transfere. Destinos proibidos ficam fora da lista e são rejeitados pela rota. | decisão do dono, 2026-12-17 (item 2) |
| RNF-01 | T1 e T2 não mudam schema, função nem política. A T3 traz UMA função nova no banco, `fn_conversation_transfer_department` (troca o setor, libera o dono e grava o evento numa transação), com a tripla de schema completa. | decisão do dono (Q-1, 2026-12-13) |
| RNF-02 | `organization_id` e o usuário vêm da sessão, nunca do corpo. | `CLAUDE.md` |

## Critérios de aceite
| ID | Cobre | Nível | Dado / Quando / Então |
|---|---|---|---|
| CA-01 | RF-01, RF-03 | tela | Dado um `agent` Offline, quando liga o controle no topo, então aparece Online e a Equipe o mostra disponível. |
| CA-02 | RF-02 | unitário | `is_available=true` com sinal de 20 min atrás é Offline; com sinal de 1 min, Online. |
| CA-03 | RF-04 | unitário | Quando a gravação falha, o controle volta e a mensagem de erro aparece. |
| CA-04 | RF-05 | unitário | Com papel `viewer`, ou com acompanhamento de suporte, o controle não é renderizado. |
| CA-05 | RF-06 | unitário | Aberta com cliente às 10:00 e resposta às 10:05: não espera. Com cliente às 10:10 depois da resposta: espera. Sem resposta alguma: espera. Fechada: não espera. |
| CA-06 | RF-07 | unitário | Dentro do expediente: 4 min59 → verde; 5 min → amarelo; 15 min → amarelo; 15 min01 → vermelho. Com expediente 09:00–18:00, cliente às 17:55 e agora 09:05 do dia seguinte: 10 min de expediente → amarelo, e o texto traz também o tempo corrido (15 h 10 min). Cliente às 19:00 e agora 20:00: 0 min de expediente → verde, com 1 h corrida no texto. Sem expediente configurado: útil igual ao corrido. |
| CA-07 | RF-08 | tela | Conversa vermelha na lista; o atendente responde; o indicador some sem recarregar. |
| CA-08 | RF-09 | unitário | Com o relógio avançando dentro do expediente, a cor muda ao cruzar 5 e 15 min de expediente, sem nova consulta de conversa. Fora do expediente a cor não muda, e o tempo corrido do texto continua avançando. |
| CA-09 | RF-10 | unitário | Conversa em `ai_handling` com `last_inbound_at` antigo não mostra espera. |
| CA-10 | RF-11 | tela | Transferir para colega com a nota "cliente pediu financeiro": a timeline mostra "Transferiu a conversa: cliente pediu financeiro". Sem nota, o botão de confirmar fica desabilitado. |
| CA-11 | RF-12 | integração | Gerente transfere conversa de A (com dono de A) para B; ela passa a ter departamento B e nenhum dono; a rodada seguinte a entrega a um membro de B. |
| CA-12 | RF-12 | unitário | `agent` chamando a transferência para setor recebe 403 e nada muda. |
| CA-13 | RF-12 | unitário | Setor que não existe, ou de outra organização: 404/422 e nada muda. |
| CA-14 | RF-12, RF-14 | integração | Falhar a liberação do dono, a nota ou a auditoria desfaz toda a transferência. Se outra transação mover a conversa antes da gravação, a segunda operação falha sem sobrescrever o destino. |
| CA-15 | RF-13 | unitário | Com `department_isolation` desligado, a opção de setor não aparece e a rota recusa. |
| CA-16 | RF-14 | unitário | A transferência para setor grava a atividade com a nota e o audit `conversation.transferred` com `to_department_id`. |
| CA-17 | RF-15 | tela | Com um único atendente online e lotado no destino, o diálogo avisa e a conversa vai para a fila. |
| CA-18 | RF-11, RF-12 | unitário | Transferir, para colega ou para setor, sem `reason` (ausente, vazio ou só espaços): a rota responde 422 e nada muda. |
| CA-19 | RF-12 | integração | Com `unit_access` ativo, gerente de A não transfere para B. Administrador da mesma organização pode fazê-lo. Depois, um perfil autorizado em B lê a conversa, as mensagens e os anexos. Um perfil autorizado exclusivamente em A perde esse acesso, inclusive por ID e URL direta. |
| CA-20 | RF-17 | tela | Gerente escolhe um destino que tira a conversa da vista dele: o diálogo mostra o aviso antes de confirmar. Destino que ele continua vendo: sem aviso. |
| CA-21 | RF-11, RF-12 | unitário | Chamada à rota com sessão **e** com token, sem `reason`: a resposta é 422 com o campo `reason` apontado em `details`, e a conversa não muda (nenhum evento de atribuição, nenhuma atividade, nenhum audit de transferência). Com `reason`, a resposta é a de hoje. |

## Riscos
- **A transferência para setor é atômica, e por isso é schema.** Decisão do dono (Q-1): a troca de setor e a
  liberação do dono acontecem numa função só, numa transação, para nunca existir setor novo com o dono antigo (furo
  de visibilidade). Custo: a T3 depende de migration, apêndice no `baseline.sql`, linha no MANIFEST e da proposta de
  schema aprovada na #68.
- **Dono antigo perde a conversa de vista.** Com o isolamento ligado, quem não é do setor novo deixa de vê-la
  quando o setor muda (`fn_can_view_conversation`). É a intenção, e o diálogo diz isso.
- **Espera na Fila × espera em "Minhas":** a mesma conversa pode estar vermelha nas duas visões. É o mesmo dado.
- **A espera passa a depender do expediente da organização.** O relógio de espera precisa conhecer
  `organizations.settings.business_hours` na tela (ver `02-design.md` §2.2). Organização sem expediente vê tempo corrido;
  esse é o comportamento "sempre dentro" de `dentroDoExpediente`, e é falha aberta de propósito.
- **A nota obrigatória quebra um contrato versionado.** `POST /api/v1/conversations/[id]/transfer` (v1) hoje aceita
  sem `reason`. Quem chama sem ele passa a receber 422, **venha da tela ou de token**: a regra é da rota, não da tela
  (RF-11, CA-21). Isso é mudança incompatível dentro da v1; o dono decidiu a nota obrigatória em toda transferência
  (DT-02, 2026-12-17), e a consequência é declarada: o fragmento da T3 em `.changes/` é `exige_acao` (ver `02-design.md` §3).
  **Chamadores, medidos em `origin/docs/68-spec-b-operador-espera-transferencia`** (o que vale na T3 é repetir os
  comandos na `develop` de então):
  - **Tela:** só `hooks/inbox/useTransferConversation.ts` chama a rota (`git grep -nE "/transfer" -- hooks components app lib workers`),
    e só `components/inbox/ReassignDialog.tsx` usa o hook. Hoje o hook envia `reason` só se preenchido
    (`...(args.reason ? { reason } : {})`) e o diálogo o rotula "Motivo (opcional)": os dois mudam na T3.
    `CRMSidePanel.tsx` **não** chama a rota (só invalida o cache de conversas).
  - **MCP:** `crm_assign_conversation` (`lib/mcp/tools/governance.ts`) **não passa pela rota**: chama `fn_conversation_assign`
    direto, e o `reason` dele é o tipo da atribuição (`transfer` | `release`), não uma nota. Não quebra, mas grava
    transferência sem nota hoje. A T3 fecha esse caminho conforme Q-7.
  - **Handoff, roteamento, retomada, claim, release e pause-ai:** usam `fn_conversation_assign` direto
    (`lib/mcp/tools/handoff.ts`, `lib/routing/worker.ts`, `lib/escalacao/retomada.ts`, `conversations/[id]/claim|release|pause-ai`,
    `conversations/_handler.ts`), nenhum pela rota. Não são transferência entre pessoas e ficam fora da DT-02.
  - **Automações:** a varredura de `lib/ai`, `lib/followup`, `lib/automations`, `lib/workflows`, `workers` e `app/api/v1/webhooks`
    não achou chamada à rota nem à ferramenta.
  - **Integração externa por token:** o código não a enxerga. **NÃO VERIFICADO:** se a rota aceita `Authorization: Bearer`
    (ela abre o cliente por cookie e passa por `requireRole`); a T3 prova com um teste de rota. O comportamento definido
    vale nos dois casos: sem `reason`, 422 e nada muda.
- **Ruído de cor:** limiares fixos em 5/15 min podem não servir a todo negócio (Q-2).

## Perguntas em aberto
| ID | Pergunta | Recomendação |
|---|---|---|
| Q-1 | Transferir para setor: duas gravações com ordem fixa e desfazer (sem schema) ou função atômica no banco (exige migration e aprovação do schema na #68)? | Sem schema agora. A falha parcial é rara, visível e recuperável; a função atômica pode vir depois sem mudar a tela | **Decidido pelo dono em 2026-12-13: função atômica no banco** (diverge da recomendação acima; ver `05-revisao.md`). |
| Q-2 | Os limiares 5/15 min são configuráveis nesta entrega? | Não: constantes nomeadas no código. Tornar configurável é uma entrega pequena à parte (`settings.routing`, sem migration) quando alguém pedir |
| Q-3 | Entra o detector de inatividade da spec 04 §8.2 (15 min sem mouse/teclado vira Offline)? | Não. O auto-offline por aba fechada já existe; mudar o sentido de "Online" para "está mexendo agora" é decisão de produto |
| Q-4 | A espera conta só conversa com humano no comando (ou na Fila)? | Sim: o cliente que fala com o robô não está esperando um atendente |
| Q-5 | A opção de setor some com o isolamento desligado? | Sim (RF-13): nesse modo a troca não muda quem recebe |
| Q-6 | Qual é a regra com `unit_access` desligado? | A transferência por setor fica indisponível. A opção não aparece na tela e a API recusa a operação sem alterar o estado. A transferência para colega segue a regra existente e exige nota. |
| Q-7 | A ferramenta MCP exige nota para transferir? | Sim. Na T3, `crm_assign_conversation` exige `note` não vazia quando `reason='transfer'`, antes de qualquer mutação, e registra a nota na timeline. A liberação (`release`) não é transferência. Declarar a incompatibilidade no fragmento `exige_acao`. |

### Critérios complementares de transferência

- Com `unit_access` desligado, a opção por setor fica oculta e uma chamada direta é recusada sem mutação.
- No MCP, transferência sem nota ou com nota em branco falha sem trocar o responsável. Com nota válida, a operação registra o motivo na timeline. A liberação mantém seu contrato.
