# 01 — Requisitos

## Contexto
A [#71](https://github.com/itConesul/CRMPI/issues/71) (PRD-05, Fase 1, sem IA) pede atalhos de texto com
`/`, agendamento de mensagens e conformidade com a janela de 24 h da API oficial. Parte do pedido já
existe no código (ver `02-design.md` §1).

## Objetivo
Entregar os critérios de aceite (1) e (3) da issue. O (2), da mensagem agendada, é da spec B.

## Não-objetivos
- Agendamento de mensagens (spec B).
- Respostas rápidas por departamento (acréscimo da spec: exige schema).
- Preencher variável de modelo automaticamente com dado do contato.
- Variável de modelo que não é texto (imagem, vídeo, documento, cupom) e carrossel com essas variáveis.
- Mudar o envio da IA, das automações e dos follow-ups (ver Q-1).
- Criar, editar ou sincronizar modelos; mudar a tela Conexões.
- Interpolar variáveis fora do campo de resposta da caixa de entrada.

## Requisitos
| ID | Requisito | Origem na issue |
|---|---|---|
| RF-01 | O menu de respostas rápidas é operável pelo teclado: setas movem, Enter escolhe, Esc fecha. | "Digitar `/` no chat filtra respostas rápidas" |
| RF-02 | A resposta escolhida substitui `{{nome_cliente}}`, `{{primeiro_nome}}` e `{{nome_atendente}}`; `{{nome}}` continua valendo. | "substitui variáveis" |
| RF-03 | Quem atende (`agent` ou acima) vê, na conversa, os modelos aprovados do número daquela conversa. | "oferecer template HSM aprovado" |
| RF-04 | O atendente preenche as variáveis de texto do modelo, vê a prévia e envia; o histórico guarda o texto preenchido. | "oferecer template HSM aprovado, com variáveis" |
| RF-05 | Em canal com janela, passadas 24 h sem mensagem do cliente, o servidor recusa o envio que não seja modelo. | "bloquear texto livre" |
| RNF-01 | A lista de modelos respeita a organização e a visibilidade da conversa (setor). | Doutrina de multi-tenancy (`CLAUDE.md`) |
| RNF-02 | Nenhum nome de provedor fora de `lib/channels` (`pnpm lint:channels` verde). | "Divergências" da issue |

## Critérios de aceite
| ID | Cobre | Nível | Dado / Quando / Então |
|---|---|---|---|
| CA-01 | RF-01 | unitário | Dado o menu aberto com duas respostas; quando aperto ↓ e Enter; então o campo recebe a segunda e nada é enviado. |
| CA-02 | RF-01 | unitário | Dado o menu aberto; quando aperto Esc; então o menu fecha e o texto digitado permanece. |
| CA-03 | RF-01 | unitário | Dado o menu sem resultado; quando aperto Enter; então nada é enviado nem inserido. |
| CA-04 | RF-02 | unitário | Dado cliente "Ana Souza" e atendente "Bruno Lima"; quando aplico um texto com as quatro variáveis; então saem "Ana Souza", "Ana", "Ana Souza" e "Bruno Lima". |
| CA-05 | RF-02 | unitário | Dado atendente sem nome; quando aplico `{{nome_atendente}}`; então o literal permanece. |
| CA-06 | RF-01, RF-02 | E2E | Aceite (1) da issue: `/boas` filtra e, com Enter, preenche o nome real. |
| CA-07 | RF-03, RNF-01 | unitário | Dado um `agent`; quando pede os modelos de uma conversa que vê; então recebe só os aprovados do número dela. `viewer` recebe 403; conversa que não vê, 404. |
| CA-08 | RF-04 | unitário | Dado um modelo com duas variáveis; então "Enviar" fica desabilitado até as duas serem preenchidas, e o envio leva `template_values` e o `body` preenchido. |
| CA-09 | RF-04 | unitário | Dado `{{1}}` no cabeçalho e `{{1}}` no corpo com valores diferentes; então a prévia e o `body` mostram cada valor no seu lugar. |
| CA-10 | RF-04 | unitário | Dado um modelo com variável que não é texto; então "Enviar" fica desabilitado e a tela diz o motivo. |
| CA-11 | RF-05 | unitário | Dado canal com janela e última mensagem do cliente há 25 h; quando uma pessoa ou token de API envia texto, mídia ou contato; então 422 `outside_messaging_window`, sem linha em `messages` e sem chamada ao canal. |
| CA-12 | RF-05 | unitário | Dado o mesmo handler; então modelo é aceito fora da janela, texto é aceito dentro dela e em canal sem janela, e o envio da IA segue como hoje. |
| CA-13 | RF-04, RF-05 | E2E | Aceite (3) da issue: conversa de canal oficial parada há 25 h não aceita texto e só reabre por modelo. |
| CA-14 | RNF-02 | medição | `pnpm lint:channels` termina com sucesso. |

## Riscos
Ver `02-design.md` §7.

## Perguntas em aberto
Os requisitos acima foram escritos com a **recomendação**. Se a decisão for outra, a spec muda antes do merge.

| ID | Pergunta | Recomendação |
|---|---|---|
| Q-1 | A recusa no servidor (RF-05) vale para quem? | Pessoa e token de API (`actor.type = "user"`). A IA já tem a própria trava; automações e follow-ups não tiveram o tratamento de erro medido. |
| Q-2 | `{{nome_atendente}}` é o nome completo ou o primeiro? | Completo, como `{{nome_cliente}}`. Ressalva: o canal já põe `*Nome:*` antes de todo texto de pessoa. |
| Q-3 | RF-03 entra nesta spec? Não estava no plano. | Sim: sem ele, `agent` e `manager` não reabrem conversa no canal oficial, e o aceite (3) não se cumpre. |
| Q-4 | Variável que não é texto fica de fora? | Sim; a tela avisa. |
