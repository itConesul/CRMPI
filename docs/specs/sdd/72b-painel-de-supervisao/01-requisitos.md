# 01 — Requisitos

## Contexto
A #72 pede: *"Painel `/app/supervisao`: na fila, em atendimento, finalizados hoje, TME médio, e tabela por
operador (status, chats abertos, TME)."* A spec A entregou as abas, o arquivamento e as etiquetas
coloridas e deixou este painel de fora porque ele exige uma função no banco e precisa respeitar o alcance
do gerente por unidade.

## Não-objetivos
- Ação a partir do painel (reatribuir, transferir, finalizar). O painel **só lê**; a ação continua na caixa de entrada.
- Histórico, gráfico por período, exportação, metas e alerta de espera estourada. Só o "agora" e o dia de hoje.
- Mudar `/app/metrics` (Desempenho) ou `fn_attendant_metrics`. O TME do painel tem definição própria (RF-05) e não substitui o `avg_first_response_seconds` de lá.
- Tabela nova (`attendance_sessions`), coluna nova ou mudança em `conversations.status`.
- Mudar o que entra na publicação do Realtime (isso é schema).
- Visão do atendente (`agent`) sobre os colegas.

## Requisitos
| ID | Requisito | Origem |
|---|---|---|
| RF-01 | Existe a tela `/app/supervisao`, aberta a `manager` e acima. Quem tem papel menor não vê a porta e, se digitar o endereço, é levado de volta. | #72: "Painel `/app/supervisao`"; Q-1 |
| RF-02 | A tela mostra quatro números: **Na fila**, **Em atendimento**, **Finalizados hoje** e **TME médio**. | #72 |
| RF-03 | **Na fila** e **Em atendimento** usam exatamente o mesmo critério das abas de mesmo nome da caixa de entrada, e portanto batem com os contadores delas. | acréscimo da spec; spec A |
| RF-04 | **Finalizados hoje** conta as conversas finalizadas (`closed`, `resolved`) cuja finalização caiu no dia de hoje, no fuso da organização (`organizations.timezone`). | #72; Q-3 |
| RF-05 | **TME** é o tempo entre a abertura de uma sessão de atendimento (`demandas.aberta_em`) e a **primeira resposta de uma pessoa** nessa sessão. O número da tela é a média das sessões abertas hoje que já tiveram resposta. Sessão sem resposta ainda não entra na média. Cliente que volta no dia seguinte abre uma sessão nova, com TME próprio. | #72: "TME por sessão"; decisão da #72 (derivar de eventos); Q-2 |
| RF-06 | A tabela por operador traz, para cada pessoa com papel `agent` ou acima dentro do alcance de quem vê: **Online/Offline**, **chats abertos** (conversas dela não finalizadas) e **TME** (RF-05 das sessões em que a primeira resposta humana foi dela). | #72; Q-5 |
| RF-07 | Cada um dos três contadores leva à aba correspondente da caixa de entrada (Fila, Em atendimento, Finalizadas). | acréscimo da spec; Q-8 |
| RF-08 | A tela se atualiza sozinha: mudança em conversa aparece sem recarregar; a presença dos operadores, em até 30 s. | #72: "painel ao vivo"; decisão da #72 (Realtime) |
| RF-09 | Cada pessoa vê **só o que o seu alcance permite** (RLS de conversa, departamento e unidade). Um gerente restrito a um setor não vê números de outro. | #72: "respeitar o alcance do gerente"; spec #263 |
| RF-10 | A tela tem porta na navegação (`lib/navigation/catalogo.ts`). | `CLAUDE.md` (DoD 14) |
| RNF-01 | A única mudança no banco é **uma função de leitura** `SECURITY INVOKER`, sem tabela, coluna, índice ou mudança de publicação nesta spec. Qualquer índice que a medição pedir vira adendo e nova aprovação. | decisão da #72; regra "alinhar o banco antes" |
| RNF-02 | Leitura pura: sem auditoria. A organização vem da organização ativa validada, nunca do corpo ou da query. | `CLAUDE.md` |
| RNF-03 | Em 390×844 a tela não tem rolagem horizontal da página; a tabela por operador rola dentro dela, ou vira cartões. | spec A (RNF-03) |
| RNF-04 | Instalação nova, sem conversa nem operador: zeros e "—" no TME, sem erro e sem tela vazia sem explicação. | doutrina de QA Visual |

## Critérios de aceite
| ID | Cobre | Nível | Dado / Quando / Então |
|---|---|---|---|
| CA-01 | RF-01 | unitário + E2E | `manager` abre `/app/supervisao` e vê os quatro números e a tabela. `agent` não vê a porta e, ao digitar o endereço, volta para a caixa de entrada. |
| CA-02 | RF-03 | integração | Com conversas em todos os comandos, "Na fila" do painel é igual a `fila` de `GET /api/v1/conversations/counts` para o mesmo usuário e o mesmo instante, nas duas situações de `automaticoDaOrg`. |
| CA-03 | RF-03 | integração | Conversa finalizada que ainda tem dono **não** entra em "Em atendimento". |
| CA-04 | RF-04, RF-08 | E2E | O gerente com o painel aberto e um atendente que finaliza uma conversa: "Finalizados hoje" sobe 1 **sem recarregar**; "Em atendimento" cai 1. Conversa finalizada ontem não conta. |
| CA-05 | RF-05 | integração | Sessão aberta às 10:00 com primeira resposta humana às 10:06: TME de 360 s. Mensagem do robô não conta como resposta. Sessão sem resposta fica fora da média. |
| CA-06 | RF-05 | integração | Cliente responde no dia seguinte a uma conversa finalizada: a sessão nova tem TME próprio e a antiga não é alterada. |
| CA-07 | RF-06 | integração | Na tabela, o TME de cada pessoa é o das sessões em que **ela** mandou a primeira resposta humana, mesmo que outra tenha ficado com a conversa depois. |
| CA-08 | RF-06 | integração + E2E | Operador com `is_available=true` aparece Online; com `false`, Offline. "Chats abertos" conta só as conversas dele não finalizadas. |
| CA-09 | RF-09 | invariante | Duas organizações: o painel de A não conta nada de B. A função chamada com a chave anônima é negada. |
| CA-10 | RF-09 | invariante | Com isolamento por departamento ligado, um gerente restrito ao setor X só tem no painel o que está no alcance dele; o admin vê tudo. |
| CA-11 | RF-08 | E2E | Mudança numa conversa atualiza os números em até 5 s; a troca de Online/Offline aparece em até 30 s. |
| CA-12 | RNF-03 | E2E (medição) | Em 390×844, `scrollWidth` da página ≤ `clientWidth` e nenhum botão passa da borda. |
| CA-13 | RF-10 | unitário | O gate `navegacao-completude` passa com a tela declarada no catálogo. |
| CA-14 | RNF-04 | integração + E2E | Organização sem conversa: todos os números em 0, TME "—", tabela com a explicação "ninguém atendendo ainda" quando não há operador. |
| CA-15 | RF-07 | unitário | Clicar em "Na fila" abre `/app/inbox?filter=unassigned`; "Em atendimento", `?filter=attending`; "Finalizados", `?filter=closed`. |

## Alinhamento com as decisões transversais (2026-12-16)
Fonte: [`docs/produto/decisoes-transversais.md`](../../../produto/decisoes-transversais.md). Prevalece sobre o texto acima onde divergir.

**Decisões aplicáveis:** EP-02 (volume), DT-03 (relógio), DT-04 (alcance), DT-06 e RP-03 (tela).

| ID | Ajuste | DT |
|---|---|---|
| RF-05 (emenda) | O TME conta **só dentro do expediente**: o da organização, até existir o do departamento. O painel mostra também o TME em **tempo corrido**, ao lado | DT-03 |
| RF-09 (emenda) | O alcance segue a matriz do piloto, sem regra nova: o **gerente vê a sua unidade** (não "um setor"), o admin vê tudo. A visão do atendente sobre os próprios atendimentos é de relatório, não deste painel (continua manager+) | DT-04 |
| RNF-05 (novo) | **Piloto:** até **4 000 conversas por organização**, com `unit_access` e `department_isolation` ativos e validados. O aceite exige p95 de até 6 s no painel e na caixa de entrada com as migrations finais e a matriz de duas unidades. Acima da capacidade, o painel mostra erro explicado, sem números parciais. **Operação plena:** 30 000 conversas com p95 do painel abaixo de 3 s, com os dois controles ativos. | EP-02 |

**Critérios de aceite acrescentados:**

| ID | Cobre | Nível | Dado / Quando / Então |
|---|---|---|---|
| CA-16 | RF-05 | integração | Dado o expediente 08–18, uma sessão aberta às 17:50 e a primeira resposta humana às 08:10 do dia seguinte, então o TME no expediente é de 20 min e o TME corrido é de 14 h 20 min. |
| CA-17 | RF-09 | invariante e E2E | Gerente de uma unidade só vê essa unidade. Gerente de duas unidades vê as duas. Atendente não abre o painel por URL direta. |
| CA-18 | RNF-05 | medição | Com 30 000 conversas, como gerente e com `unit_access` e `department_isolation` ativos, o p95 da leitura do painel fica abaixo de 3 s. A meta permanece aberta até essa medição. |
