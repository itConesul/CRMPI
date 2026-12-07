# 01 — Requisitos

## Contexto
A [#71](https://github.com/itConesul/CRMPI/issues/71) pede agendar mensagem para data e hora futuras,
enviada "mesmo com o navegador fechado", com aviso das pendentes e botão de cancelar. Não existe nada
disso no código. O `docs/prd/04-prd-pipeline-attendance.md` a listava como pós-MVP; a #71 a traz agora.

## Objetivo
Cumprir o aceite (2) da #71: a mensagem agendada sai no horário com o navegador fechado.

## Não-objetivos
- Agendar mídia, áudio, contato ou modelo aprovado (só texto; ver Q-2).
- Mensagem recorrente.
- Editar uma agendada: cancela-se e cria-se outra.
- Agendar em lote ou para vários contatos (PRD-08).
- Agendamento pela IA, por automação, por MCP ou pela API com token.
- Tela de listagem geral de agendadas: elas aparecem na conversa.
- Tipo novo de aviso na Central.
- Reenvio automático de agendada que falhou.

## Requisitos
| ID | Requisito | Origem |
|---|---|---|
| RF-11 | Quem atende (`agent`+) e vê a conversa agenda um texto para um instante futuro, vendo o fuso da hora escolhida. | #71: "Agendar mensagem para data/hora futura"; melhoria 5 |
| RF-12 | A mensagem sai no horário sem nenhum navegador aberto, como mensagem de quem a agendou. | #71: aceite (2) |
| RF-13 | A conversa mostra as pendentes, e quem pode agendar nela pode cancelá-las. | #71: "banner com as pendentes do lead e botão cancelar" |
| RF-14 | Na hora do envio o sistema confere contato bloqueado ou anonimizado, canal arquivado, janela de 24 h e se o autor ainda pode enviar. Impedida, não sai, registra o motivo e avisa na Central. | #71: melhorias 3 e 4; W-04; `restricao-de-canal.md` |
| RF-15 | Se o cliente escrever depois do agendamento e antes do envio, a mensagem não sai e o atendente é avisado. | Q-1 |
| RF-16 | Cada agendada sai no máximo uma vez. Envio interrompido ou sem confirmação vira falha com aviso, sem reenvio. | `CLAUDE.md`: "envio em dobro é pior que não-envio"; #71: melhoria 2 |
| RF-17 | O horário respeita a janela de envio do número: fora dela o agendamento é recusado; atraso do disparador empurra para a próxima abertura. | #71: melhoria 4; Q-3 |
| RF-18 | Em canal com janela de 24 h, não se agenda para depois do fechamento dela. | #71: melhoria 3; Q-2 |
| RF-19 | Anonimizar o contato cancela as pendentes e apaga o texto de todas as agendadas dele. | `CLAUDE.md`, LGPD |
| RNF-11 | Organização e setor: quem não vê a conversa não lê, cria nem cancela agendadas dela, nem pela API de dados direta. | Doutrina de multi-tenancy |
| RNF-12 | A mudança chega a quem já instalou: migration, apêndice no `baseline.sql`, `MANIFEST.md` e disparador no `scheduler`, sem edição manual. | Doutrina de migrations e de packaging |
| RNF-13 | Criar e cancelar geram auditoria; rodada do disparador sem efeito não audita. | `CLAUDE.md`, audit log |

## Critérios de aceite
| ID | Cobre | Nível | Dado / Quando / Então |
|---|---|---|---|
| CA-21 | RF-11 | unitário | Dado um `agent` numa conversa que vê; quando agenda um texto para o futuro; então nasce uma agendada `pending`. Instante passado, texto vazio ou com variável conhecida por preencher: recusado. |
| CA-22 | RF-11, RNF-11 | invariante | Dado duas organizações e dois setores; então ninguém lê agendada de conversa que não vê, e o papel autenticado não consegue inserir, alterar nem apagar direto na tabela. |
| CA-23 | RF-12 | unitário | Dado uma agendada vencida; quando o disparador roda; então o envio sai pelo handler de mensagens com o autor como remetente, e a linha vira `sent` ligada à mensagem. |
| CA-24 | RF-13 | unitário | Dado duas pendentes; então a conversa mostra as duas com data, hora e fuso, e cancelar uma a tira da lista. Cancelar uma já em envio: 409. |
| CA-25 | RF-14 | unitário | Dado, no momento do envio, contato bloqueado, contato anonimizado, canal arquivado, janela fechada ou autor removido; então não há chamada ao canal, a linha registra o motivo e há aviso com a conversa. |
| CA-26 | RF-15 | unitário | Dado `last_inbound_at` posterior ao agendamento; quando o disparador roda; então não envia, marca cancelada por resposta do cliente e avisa. |
| CA-27 | RF-16 | unitário | Dado duas execuções simultâneas do disparador; então um único envio. Dado uma linha em envio há mais de 5 min; então vira falha com aviso, sem novo envio. |
| CA-28 | RF-16 | unitário | Dado o handler devolvendo a mensagem como `queued` ou `failed`; então a agendada vira falha com aviso. |
| CA-29 | RF-17 | unitário | Dado um horário fora da janela do número; então o agendamento é recusado com a próxima abertura sugerida. Dado disparo atrasado para fora da janela; então espera a abertura. |
| CA-30 | RF-18 | unitário | Dado canal com janela e última mensagem do cliente há 20 h; então agendar para daqui a 5 h é recusado e para daqui a 3 h é aceito. |
| CA-31 | RF-19 | invariante | Dado um contato com agendadas; quando é anonimizado; então as pendentes ficam canceladas e nenhum texto permanece. |
| CA-32 | RNF-12 | invariante | `pnpm test:db` aplica o `baseline.sql` em instalação e em atualização, e `pnpm test:shell` passa. |
| CA-33 | RNF-13 | unitário | Criar e cancelar auditam; o disparador audita só quando envia ou encerra alguma. |
| CA-34 | RF-12, RF-13 | E2E | Aceite (2) da #71: agendo, fecho o navegador, o disparador roda e a mensagem aparece na conversa. |

## Riscos
Ver `02-design.md` §7.

## Perguntas em aberto
Os requisitos foram escritos com a **recomendação**. Se a decisão for outra, a spec muda antes do merge.

| ID | Pergunta | Recomendação |
|---|---|---|
| Q-1 | O cliente escreve antes do horário: cancela ou envia mesmo assim? | Cancelar e avisar. O texto foi escrito sem conhecer a resposta. |
| Q-2 | No canal oficial, texto livre só vale até a janela fechar. Recusar o agendamento além dela ou permitir agendar um modelo? | Recusar. Agendar modelo é outra entrega. |
| Q-3 | Horário fora da janela de envio do número (padrão 7h–22h): recusar ao agendar ou permitir? | Recusar, sugerindo a próxima abertura. |
| Q-4 | Quem agendou saiu da empresa ou virou `viewer` antes do envio: envia? | Não enviar e avisar. Transferir a conversa não cancela. |

### O que o projeto já responde (não são perguntas)
| Assunto | Resposta | Fonte |
|---|---|---|
| Janela fechada na hora do envio | Não envia, registra e avisa; adiar não resolve | `docs/doctrine/restricao-de-canal.md`; W-04 |
| Quem vê e cancela | `agent`+ que vê a conversa | policies de `conversation_notes` no `baseline.sql` |
| Fora do expediente | Agendar é barrado ao `agent`; o disparador não é | `docs/specs/sdd/67-expediente-e-setor/01-requisitos.md`, RNF-1 |
| Envio em dúvida | Não reenviar | `app/api/v1/cron/recover-stuck-messages/route.ts` |
