# 01 — Requisitos

## Contexto
A #68 pede três coisas além da distribuição (spec A): o operador alterna **Online/Offline** para entrar e sair
da roleta; a lista mostra **há quanto tempo o cliente espera** (verde < 5 min, amarelo 5–15, vermelho > 15);
e a conversa pode ser **transferida para um colega ou para um setor**, com motivo registrado na timeline.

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

## Requisitos
| ID | Requisito | Origem |
|---|---|---|
| RF-01 | Todo usuário `agent` ou superior liga e desliga a **própria** disponibilidade, de qualquer tela do app. | #68: "Operador alterna Online/Offline" |
| RF-02 | O controle mostra o estado real: **Online** só com `is_available` e sinal de vida dentro de 15 min; senão **Offline**. | acréscimo: é o mesmo critério do roteador (`isHeartbeatStale`) |
| RF-03 | Ligar põe a pessoa no rodízio; desligar a tira. As conversas que ela já tem continuam com ela. | #68 |
| RF-04 | Se a gravação falha, o controle volta ao estado anterior e diz o que aconteceu. | acréscimo: sem isso a tela mente sobre estar no rodízio |
| RF-05 | `viewer` e acompanhamento de suporte não veem o controle. | acréscimo: a rota recusa os dois |
| RF-06 | Uma conversa **espera resposta** quando está aberta e tem mensagem do cliente sem resposta posterior: `last_inbound_at` preenchido e (`last_outbound_at` vazio ou anterior). Calculado, sem coluna nova. | #68 + DIRC "Calcular" |
| RF-07 | A lista mostra, nas conversas que esperam, o tempo e a cor: verde abaixo de 5 min, amarelo de 5 a 15, vermelho acima de 15. A cor nunca é a única informação: o tempo aparece em texto. | #68 |
| RF-08 | Ao responder, o indicador some sem recarregar a página. | #68, aceite (2): "o badge some na hora" |
| RF-09 | Sem ação do usuário, o tempo e a cor se atualizam ao longo do tempo. | acréscimo |
| RF-10 | Conversa que a IA atende (sem humano no comando) não entra na conta de espera. | acréscimo: o cliente espera o robô, não uma pessoa. Q-4 |
| RF-11 | Transferir para colega, com motivo opcional, continua como hoje e o motivo aparece na timeline da conversa. | #68 (já existe) |
| RF-12 | Gerente e administrador transferem a conversa **para um departamento**, com motivo opcional. A conversa passa a pertencer a ele, fica sem dono e a distribuição (spec A) a entrega a um membro. | #68: "transferir para colega ou setor" |
| RF-13 | A transferência para setor só é oferecida com o isolamento por departamento ligado. | acréscimo: desligado, vale o departamento do número (`lib/routing/eligibles.ts:47`) e a troca não mudaria quem recebe |
| RF-14 | A transferência para setor deixa um registro na timeline (com o motivo) e uma entrada de audit. | #68 |
| RF-15 | Se o departamento de destino não tem ninguém disponível, a conversa espera na fila e o gerente é avisado na própria tela, antes de confirmar. | spec A, RF-03 |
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
| CA-06 | RF-07 | unitário | 4 min59 → verde; 5 min → amarelo; 15 min → amarelo; 15 min01 → vermelho. O texto traz o tempo. |
| CA-07 | RF-08 | tela | Conversa vermelha na lista; o atendente responde; o indicador some sem recarregar. |
| CA-08 | RF-09 | unitário | Com o relógio avançando, a cor muda ao cruzar 5 e 15 min, sem nova consulta. |
| CA-09 | RF-10 | unitário | Conversa em `ai_handling` com `last_inbound_at` antigo não mostra espera. |
| CA-10 | RF-11 | tela | Transferir para colega com motivo "cliente pediu financeiro": a timeline mostra "Transferiu a conversa: cliente pediu financeiro". |
| CA-11 | RF-12 | integração | Gerente transfere conversa de A (com dono de A) para B; ela passa a ter departamento B e nenhum dono; a rodada seguinte a entrega a um membro de B. |
| CA-12 | RF-12 | unitário | `agent` chamando a transferência para setor recebe 403 e nada muda. |
| CA-13 | RF-12 | unitário | Setor que não existe, ou de outra organização: 404/422 e nada muda. |
| CA-14 | RF-12 | integração | Se a liberação do dono falha dentro da função, a transação inteira é desfeita: setor e dono ficam como estavam e a resposta é erro. Não existe estado parcial. |
| CA-15 | RF-13 | unitário | Com o isolamento desligado, a opção de setor não aparece e a rota recusa. |
| CA-16 | RF-14 | unitário | A transferência para setor grava a atividade com o motivo e o audit `conversation.transferred` com `to_department_id`. |
| CA-17 | RF-15 | tela | Setor sem ninguém disponível: o diálogo avisa antes de confirmar; confirmando, a conversa vai para a fila. |

## Riscos
- **A transferência para setor é atômica, e por isso é schema.** Decisão do dono (Q-1): a troca de setor e a
  liberação do dono acontecem numa função só, numa transação, para nunca existir setor novo com o dono antigo (furo
  de visibilidade). Custo: a T3 depende de migration, apêndice no `baseline.sql`, linha no MANIFEST e da proposta de
  schema aprovada na #68.
- **Dono antigo perde a conversa de vista.** Com o isolamento ligado, quem não é do setor novo deixa de vê-la
  quando o setor muda (`fn_can_view_conversation`). É a intenção, e o diálogo diz isso.
- **Espera na Fila × espera em "Minhas":** a mesma conversa pode estar vermelha nas duas visões. É o mesmo dado.
- **Ruído de cor:** limiares fixos em 5/15 min podem não servir a todo negócio (Q-2).

## Perguntas em aberto
| ID | Pergunta | Recomendação |
|---|---|---|
| Q-1 | Transferir para setor: duas gravações com ordem fixa e desfazer (sem schema) ou função atômica no banco (exige migration e aprovação do schema na #68)? | Sem schema agora. A falha parcial é rara, visível e recuperável; a função atômica pode vir depois sem mudar a tela | **Decidido pelo dono em 2026-12-13: função atômica no banco** (diverge da recomendação acima; ver `05-revisao.md`). |
| Q-2 | Os limiares 5/15 min são configuráveis nesta entrega? | Não: constantes nomeadas no código. Tornar configurável é uma entrega pequena à parte (`settings.routing`, sem migration) quando alguém pedir |
| Q-3 | Entra o detector de inatividade da spec 04 §8.2 (15 min sem mouse/teclado vira Offline)? | Não. O auto-offline por aba fechada já existe; mudar o sentido de "Online" para "está mexendo agora" é decisão de produto |
| Q-4 | A espera conta só conversa com humano no comando (ou na Fila)? | Sim: o cliente que fala com o robô não está esperando um atendente |
| Q-5 | A opção de setor some com o isolamento desligado? | Sim (RF-13): nesse modo a troca não muda quem recebe |
