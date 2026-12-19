# 01 — Requisitos

## Contexto
A #68 (PRD-02) pede que atendimentos novos sejam distribuídos por rodízio "entre os online do
departamento". O rodízio existe, com a lista de responsáveis por número, e os departamentos também
(#67). Com o número ligado a um departamento (#268), a conversa já nasce com um, e o rodízio passou a
considerar só os membros do departamento do número (#272, com o isolamento ligado ou não).

A distribuição ainda não usa o departamento da **conversa**. Os dois podem diferir: o número entrega o
departamento só na criação, então trocar o departamento do número não muda as conversas que já existem.

## Objetivo
Quem recebe uma conversa pela distribuição automática é do departamento dela.

## Não-objetivos
- Botão Online/Offline do operador e sinal de vida (spec B).
- Cores e limiares do tempo de espera (spec B).
- Transferir para um departamento (spec B).
- Mudar o dono de conversa já atribuída.
- Mudar o modo de distribuição, o expediente, a capacidade ou a ordem do rodízio.
- Conferir o departamento dentro de `fn_channel_routing_claim` (exigiria migration).
- Contar fila ou atendentes disponíveis por departamento (`getQueueStatus`).
- Ajustar o roster que a IA consulta antes de avisar o cliente (`lib/escalacao/atendentes.ts`).
- Mudar o texto do aviso de conversa sem responsável (exigiria migration; Q-2).

## Requisitos
| ID | Requisito | Origem |
|---|---|---|
| RF-01 | Com o isolamento ligado, conversa com departamento só é distribuída a quem é membro dele, mesmo que o número seja de outro departamento. | #68: "entre os online do departamento" |
| RF-02 | `manager` e `admin` que não são membros do departamento não entram no rodízio dele. | decisão D3 |
| RF-03 | Sem membro elegível, a conversa fica na fila, a distribuição continua tentando e o aviso existente é aberto. Ela nunca vai para fora do departamento. | decisão D2 |
| RF-04 | O repasse da IA para uma pessoa segue RF-01 a RF-03; um destino pedido que não seja membro é ignorado. | acréscimo da spec: usa a mesma seleção |
| RF-05 | Com o isolamento desligado, ou conversa sem departamento, nada muda: número com departamento segue restrito aos membros dele; número sem departamento, sem filtro. | comportamento da `develop` (#272) |
| RF-06 | Quando o número tem lista de responsáveis, vale quem está na lista **e** é membro do departamento que vale (RF-01 ou RF-05). | regra atual do número, somada a RF-01 |
| RNF-01 | Nenhuma mudança de schema, função ou política. | decisão desta spec |
| RNF-02 | Se não for possível ler o interruptor ou os membros, ninguém é atribuído e a distribuição tenta de novo. | `CLAUDE.md`; mesmo critério da transferência (#67) |

## Critérios de aceite
| ID | Cobre | Nível | Dado / Quando / Então |
|---|---|---|---|
| CA-01 | RF-01 | unitário | Dado isolamento ligado e conversa do departamento A, quando se listam os elegíveis, então só membros de A aparecem. |
| CA-02 | RF-02 | unitário | Dado um `manager` e um `admin` disponíveis que não são membros de A, então nenhum dos dois é elegível. |
| CA-03 | RF-05 | unitário | Com o isolamento desligado, ou sem departamento na conversa, a lista de elegíveis é a mesma de hoje, com e sem departamento no número. |
| CA-04 | RF-06 | unitário | Dado responsáveis do número que não são membros de A, então não são elegíveis; sem interseção, a lista é vazia. |
| CA-05 | RNF-02 | unitário | Quando a leitura do interruptor ou dos membros falha, a seleção falha e não devolve candidatos. |
| CA-06 | RF-01, RF-03 | unitário | O distribuidor passa o departamento da conversa à seleção; sem membro elegível, não reserva ninguém, reagenda e, esgotadas as tentativas, abre o aviso. |
| CA-07 | RF-04 | unitário | No repasse da IA, um destino pedido de fora do departamento não é atribuído; sem membro elegível, a conversa entra na fila. |
| CA-08 | RF-01 | integração | Aceite (1) da #68: dois membros disponíveis em A e um atendente de B também disponível, quatro conversas de A: cada membro de A recebe duas e o de B, nenhuma. |
| CA-10 | RF-01 | unitário | Dado isolamento ligado, número do departamento A e conversa do departamento B, então só membros de B são elegíveis: nem os de A, nem apenas quem é dos dois. |
| CA-09 | RF-03 | integração | Só o atendente de B disponível: a conversa de A fica sem dono; quando um membro de A fica disponível, a rodada seguinte a entrega a ele. |

## Riscos
- **Mais conversa esperando:** departamento sem membro disponível passa a acumular fila. O aviso é aberto
  depois de `max_retries` tentativas.
- **Atendente que sai do ar sozinho:** o cron `attendant-heartbeat` desliga quem passa 15 minutos sem
  sinal de vida, e não foi encontrado no navegador quem o renove (lido, não testado). Com o filtro, isso
  pesa mais em departamento pequeno. Tratado na spec B.
- **Janela entre escolher e reservar:** a reserva no banco não confere o departamento; um membro retirado
  nesse instante ainda recebe.

## Perguntas em aberto
Q-1 e Q-2 foram decididas pela recomendação abaixo ([`05-revisao.md`](05-revisao.md)); o revisor pode
revertê-las. Q-3 surgiu na nova medição e aguarda o review.

| ID | Pergunta | Recomendação |
|---|---|---|
| Q-1 | O repasse da IA atribui a uma pessoa mesmo com a distribuição em modo manual. Esta spec mantém isso? | Sim: só passa a respeitar o departamento. Mudar o modo é outra decisão |
| Q-2 | O aviso atual manda conferir responsáveis e disponibilidade, sem citar departamento. Serve? | Sim: mudar o texto exige migration |
| Q-3 | Número de um departamento e conversa de outro, com o isolamento ligado: qual vale? | O da conversa: é ele que decide quem a vê (#67) |

## Alinhamento com as decisões transversais (2026-12-16)
Fonte: [`docs/produto/decisoes-transversais.md`](../../../produto/decisoes-transversais.md). Prevalece sobre o texto acima onde divergir.

**Decisões aplicáveis:** EP-02 (volume), DT-01 (departamento da conversa), DT-03 (relógio), DT-05 (distribuição), DT-06 e RP-03 (tela).

| ID | Ajuste | DT |
|---|---|---|
| RF-03 (emenda) | Sem membro online no departamento, a conversa fica na fila **do departamento** e o aviso vai ao **gerente da unidade** do departamento. O aviso atual (texto sobre responsáveis e disponibilidade, sem destinatário definido) não atende a isso: fica como pendência desta spec. Mudar o texto ou o destinatário exige migration (Q-2) e proposta de schema na #68 | DT-05 |
| RF-05 (nota) | Na Cone Sul o isolamento por departamento fica **ligado** (piloto). O comportamento com o interruptor desligado continua como está, mas os critérios de aceite principais usam o ligado | DT-05 |
| Q-3 | Fechada: vale o departamento da **conversa**, que nasce no do número | DT-01 |
| RF-07 (novo) | Fora do expediente nenhum atendente recebe conversa pela distribuição (RF-12 da #67), e o cliente recebe a ausência da URA (#73). Expediente: o da organização até existir o do departamento | DT-05, DT-03 |

**Critérios de aceite negativos acrescentados:**

| ID | Cobre | Nível | Dado / Quando / Então |
|---|---|---|---|
| CA-11 | RF-01, RF-03 | integração | Dado dois membros de A online e quatro conversas de A, quando um deles fica offline depois da 2ª distribuição, então as conversas restantes vão só para o que continua online, e nenhuma vai para quem ficou offline. |
| CA-12 | RF-01 | integração | Dado o único membro online de A com a capacidade cheia, quando chega conversa de A, então ela fica na fila de A, sem dono, e a rodada seguinte a entrega quando a capacidade abrir. |
| CA-13 | RF-07 | integração | Dado o expediente 08–18 e um membro de A online às 22h, quando chega conversa de A, então ninguém a recebe e ela fica na fila de A. |
| CA-14 | RF-03 | integração | Dado ninguém online em A, esgotadas as tentativas, então o aviso chega ao gerente da unidade de A e a ninguém de outra unidade. *(Depende da pendência do RF-03.)* |
