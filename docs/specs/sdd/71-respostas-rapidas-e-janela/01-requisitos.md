# 01 — Requisitos

## Contexto
A [#71](https://github.com/itConesul/CRMPI/issues/71) (PRD-05, Fase 1, sem IA) pede atalhos de texto com
`/`, agendamento de mensagens e conformidade com a janela de 24 h da API oficial. Parte do pedido já
existe no código (ver `02-design.md` §1). A regra de negócio **W-04**
(`docs/business-rules/00-business-rules-catalog.md`) manda barrar a automação fora da janela, registrar
alerta e avisar o atendente.

## Objetivo
Entregar os critérios de aceite (1) e (3) da issue e cumprir a W-04. O aceite (2), da mensagem agendada,
é da spec B.

## Não-objetivos
- Agendamento de mensagens (spec B).
- Respostas rápidas por departamento (acréscimo da spec: exige schema).
- Preencher variável de modelo automaticamente com dado do contato.
- Subir arquivo para variável de mídia: o atendente informa um link.
- Mudar a trava de janela do motor do agente (`before_send`), que continua sendo a primeira barreira.
- Automação, follow-up ou IA passar a disparar modelo no lugar do texto barrado.
- Tipo novo de aviso na Central e qualquer mudança de schema.
- Criar, editar ou sincronizar modelos; mudar a tela Conexões.
- Interpolar variáveis fora do campo de resposta da caixa de entrada.

## Requisitos
| ID | Requisito | Origem |
|---|---|---|
| RF-01 | O menu de respostas rápidas é operável pelo teclado: setas movem, Enter escolhe, Esc fecha. | #71: "Digitar `/` no chat filtra respostas rápidas" |
| RF-02 | A resposta escolhida substitui `{{nome_cliente}}`, `{{primeiro_nome}}` e `{{nome_atendente}}` (nome completo); `{{nome}}` continua valendo. | #71: "substitui variáveis" |
| RF-03 | Quem atende (`agent` ou acima) vê, na conversa, os modelos aprovados do número daquela conversa. | #71: "oferecer template HSM aprovado" |
| RF-04 | O atendente preenche todas as variáveis do modelo (texto, link de mídia, cupom, sufixo de URL), vê a prévia e envia; o histórico guarda o texto preenchido. | #71: "com variáveis"; `docs/doctrine/restricao-de-canal.md`, contrato de parâmetros |
| RF-05 | Em canal com janela, passadas 24 h sem mensagem do cliente, o servidor recusa o envio que não seja modelo, venha de quem vier: pessoa, token de API, automação ou IA. | #71: "bloquear texto livre"; W-04; review do #269 |
| RF-06 | O envio sem pessoa na tela recusado por RF-05 (automação, follow-up, aviso de passagem para humano e resposta do runtime) não é repetido, registra o motivo e abre aviso na Central ligado à conversa. No motor do agente o tratamento de falha não muda: a nova tentativa é barrada pela trava `before_send`. | W-04; review do #269; emenda de 2026-12-07 |
| RF-07 | Resposta ao cliente com variável conhecida ainda por preencher não é enviada, e a tela diz qual. | `docs/prd/04-prd-pipeline-attendance.md`: "variável obrigatória vazia bloqueia envio" |
| RNF-01 | A lista de modelos respeita a organização e a visibilidade da conversa (setor). | Doutrina de multi-tenancy (`CLAUDE.md`) |
| RNF-02 | Nenhum nome de provedor fora de `lib/channels` (`pnpm lint:channels` verde). | #71: "Divergências" |

Variáveis conhecidas: `{{nome}}`, `{{nome_cliente}}`, `{{primeiro_nome}}`, `{{nome_atendente}}`.

## Critérios de aceite
| ID | Cobre | Nível | Dado / Quando / Então |
|---|---|---|---|
| CA-01 | RF-01 | unitário | Dado o menu aberto com duas respostas; quando aperto ↓ e Enter; então o campo recebe a segunda e nada é enviado. |
| CA-02 | RF-01 | unitário | Dado o menu aberto; quando aperto Esc; então o menu fecha e o texto digitado permanece. |
| CA-03 | RF-01 | unitário | Dado o menu sem resultado; quando aperto Enter; então nada é enviado nem inserido. |
| CA-04 | RF-02 | unitário | Dado cliente "Ana Souza" e atendente "Bruno Lima"; quando aplico `{{nome}}`, `{{nome_cliente}}`, `{{primeiro_nome}}` e `{{nome_atendente}}`; então saem "Ana Souza", "Ana Souza", "Ana" e "Bruno Lima". |
| CA-05 | RF-02 | unitário | Dado atendente sem nome; quando aplico `{{nome_atendente}}`; então o literal permanece. |
| CA-06 | RF-01, RF-02 | E2E | Aceite (1) da #71: `/boas` filtra e, com Enter, preenche o nome real. |
| CA-07 | RF-03, RNF-01 | unitário | Dado um `agent`; quando pede os modelos de uma conversa que vê; então recebe só os aprovados do número dela. `viewer` recebe 403; conversa que não vê, 404. |
| CA-08 | RF-04 | unitário | Dado um modelo com duas variáveis; então "Enviar" fica desabilitado até as duas serem preenchidas, e o envio leva `template_values` e o `body` preenchido. |
| CA-09 | RF-04 | unitário | Dado `{{1}}` no cabeçalho e `{{1}}` no corpo com valores diferentes; então a prévia e o `body` mostram cada valor no seu lugar. |
| CA-10 | RF-04 | unitário | Dado um modelo com cabeçalho de imagem; então a tela pede o link, "Enviar" só habilita com ele, e o link vai em `template_values`. |
| CA-11 | RF-05 | unitário | Dado canal com janela e última mensagem do cliente há 25 h; quando uma pessoa, um token de API, uma automação ou a IA envia texto, mídia ou contato; então 422 `outside_messaging_window`, sem linha em `messages` e sem chamada ao canal. |
| CA-12 | RF-05 | unitário | Dado o mesmo handler; então modelo é aceito fora da janela, e texto é aceito dentro dela e em canal sem janela. Envio que já saiu, reapresentado com o mesmo identificador depois de a janela fechar, devolve a mensagem em vez de recusar. |
| CA-13 | RF-04, RF-05 | E2E | Aceite (3) da #71: conversa de canal oficial parada há 25 h não aceita texto e só reabre por modelo. |
| CA-14 | RNF-02 | medição | `pnpm lint:channels` termina com sucesso. |
| CA-15 | RF-07 | unitário | Dado o campo de resposta com `{{primeiro_nome}}`; quando aperto Enter ou "Enviar"; então nada é enviado e a tela cita a variável. Em nota interna, o envio segue normal. |
| CA-16 | RF-06 | unitário | Dado uma regra de automação (texto fixo ou texto de IA) recusada pela janela; então a ação termina `failed` com o motivo e há aviso `message_send_stuck` com a conversa. |
| CA-17 | RF-06 | unitário | Dado um follow-up de envio imediato recusado pela janela; então o job é encerrado sem nova tentativa, a inscrição registra o pulo com o motivo e há aviso com a conversa. |
| CA-18 | RF-06 | unitário | Dado o aviso de passagem para humano (`avisarLeadDoCrm`) recusado pela janela; então não lança, devolve `avisado: false` com o motivo `outside_messaging_window`, a passagem e a resposta do caso seguem, e há aviso com a conversa. |
| CA-19 | RF-06 | unitário | Dado a resposta final do runtime (`sendFinalResponse`) recusada pela janela; então devolve nulo sem lançar e há aviso com a conversa. |
| CA-20 | RF-06 | unitário | Dado um envio do motor cuja janela fechou depois da trava, recusado pelo handler e tentado de novo; então a trava `before_send` veta com `messaging_window_closed` e nada chega ao canal. |

## Riscos
Ver `02-design.md` §7.

## Perguntas em aberto
Nenhuma. As decisões estão em [`05-revisao.md`](05-revisao.md).
