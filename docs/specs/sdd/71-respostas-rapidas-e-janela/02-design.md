# 02 — Design

**Verificado em:** `8df4111` · por leitura de código; o sistema não foi executado.

## 1. O que existe hoje (verificado)
| Peça | Onde | Observação |
|---|---|---|
| Menu `/` | `components/inbox/composer/TemplateMenu.tsx`, `Composer.tsx` | Filtra por título e atalho. Escolha só por clique: com o menu aberto o Enter é engolido e o menu não trata teclas. |
| Variáveis | `lib/inbox/template-vars.ts` | Só `{{nome}}` e `{{primeiro_nome}}`. Não há `{{nome_cliente}}` nem `{{nome_atendente}}`. |
| Teclado de lista | `components/inbox/composer/MentionMenu.tsx` (`teclaNoMenu`) | Já usado pelo `@`. |
| Nome no fio | `lib/messaging/prefixo-do-atendente.ts` | Texto de pessoa sai como `*Nome:*` + texto. |
| Regra da janela | `lib/channels/janela.ts` (`estadoDaJanela`) | Calculada de `last_inbound_at`; o canal por QR não tem janela. |
| Bloqueio na tela | `InboxLayout.tsx`, `JanelaFechadaAviso.tsx`, `JanelaSelo.tsx` | Barra a resposta e oferece modelo. |
| Envio | `app/api/v1/messages/_handler.ts` (`sendMessageHandler`) | **Não confere a janela.** É o caminho de tela, MCP, automação, follow-up e IA. |
| Atores | `lib/api/handlers/types.ts`, `lib/mcp/auth.ts` | Token MCP externo chega como `user`; run de agente como `ai_agent`; automação como `webhook_source`. |
| Trava da IA | `lib/agent-engine/guardrails/before-send.ts` | Já usa `isWindowOpen`. O follow-up do worker (`followup-turn.ts`) passa por ela. |
| Automações | `lib/automation/actions/send-whatsapp.ts`, `send-ai-message.ts` | Não conferem a janela de 24 h. Exceção do envio vira ação `failed`, sem aviso na Central. |
| Follow-up de envio imediato | `lib/followup/enviar-texto-fixo.ts` | Não confere a janela. Exceção devolve o job para `pending`. |
| Aviso de passagem para humano | `lib/ai/handoff/aviso-ao-lead.ts` | Envia como `ai_agent`, sem conferir a janela. Chamado pelo orquestrador e pela resposta de caso (`app/api/v1/ai/cases/[id]/reply/route.ts`), que pode ocorrer dias depois. Nunca lança; a rota grava o desfecho em `avisoAoLead`. |
| Resposta do runtime | `lib/ai/runtime/finalize.ts` (`sendFinalResponse`) | Envia como `ai_agent`, sem conferir a janela. Erro vira nulo e `console.error`. |
| Envio do motor | `lib/agent-engine/edge/crm/send-message.ts` | Erro do handler que não seja 403 vira `CrmTransportError` ou `SendToolError`; `edge/channel/waha-adapter.ts` trata os dois como `unavailable`, e o turno é repetido pela fila. Antes de cada envio novo passa o `before_send`. |
| Aviso de envio que falhou | `lib/automation/desfecho-do-envio.ts` (`avisarEnvioQueFalhou`) | Abre `message_send_stuck` na Central, com a conversa; agrupa por organização em 15 min. |
| Lista de modelos (oficial) | `app/api/v1/channels/templates/route.ts` | **Exige `admin`.** O aviso da caixa de entrada usa esta rota. Não filtra por número. |
| Lista de modelos (parceiro) | `app/api/v1/channels/partner/templates/route.ts` | Sem checagem de papel; filtra pela conexão de parceiro, não pela da conversa; **não devolve `slots`**. |
| Variáveis do modelo | `lib/channels/meta/template-contract.ts`, `build-components.ts` (`slotKey`) | `template_values` já é aceito pelo envio e conferido por `lib/channels/conferir-definicao.ts`. |
| Preenchimento na tela | `JanelaFechadaAviso.tsx` | Não preenche. Manda "envie por Conexões → Templates", mas nenhuma outra tela envia modelo. |
| Prévia renderizada | `lib/channels/meta/render-template.ts` | Indexa o valor só pela chave: `{{1}}` do cabeçalho e do corpo colidem. |

**NÃO VERIFICADO:** comportamento em execução de cada item; o que `agent` vê hoje no aviso quando a rota
devolve 403 (pela leitura, "Nenhum modelo aprovado ainda"); se um canal oficial de teste, sem conta Meta,
sustenta o E2E do CA-13; o estado deixado pelo registro de envio (`send-ledger`) quando o handler recusa.

## 2. Decisão de design
**Respostas rápidas.** O `Composer` passa a controlar o item ativo do `TemplateMenu` com `teclaNoMenu`,
como no `@`. `interpolateTemplate` recebe também o nome do atendente, que o `InboxLayout` já tem em `useAuth`.
Antes de enviar uma resposta (não uma nota), o `Composer` procura variável conhecida sobrando e, se achar,
não envia e mostra qual.

**Modelos.** Rota nova por conversa. O número e o canal saem da conversa, lida com o cliente de sessão
(a RLS aplica organização e setor). Devolve só os aprovados daquele número, com os campos a preencher.
O aviso passa a usá-la, o que vale para os dois canais com janela sem a tela saber qual é. Cada variável vira
um campo; mídia pede o link. A prévia aplica o valor pela posição (cabeçalho, corpo, botão), não só pela chave.

**Janela.** O handler passa a ler `last_inbound_at` e, quando `type` é diferente de `template`, aplica
`estadoDaJanela` antes de inserir a mensagem, **sem olhar o ator**. Lista de atores deixaria de fora o
próximo caminho de envio que nascer.

**Envio sem pessoa na tela, recusado (W-04).** As duas ações de automação e o follow-up de envio imediato reconhecem o erro
`outside_messaging_window`, registram o motivo e chamam `avisarEnvioQueFalhou`. O follow-up encerra o job e
registra o desfecho `skipped`: repetir não reabre a janela (`restricao-de-canal.md`, invariante 2).
`avisarLeadDoCrm` e `sendFinalResponse` mantêm o contrato de não lançar, e passam a reconhecer o erro e abrir
o aviso.

**Motor do agente: sem mudança.** O `before_send` já barra antes do envio; a recusa do handler só alcança a
janela que fecha entre a trava e o envio, e a nova tentativa é vetada pela própria trava. Criar um desfecho
definitivo mexeria em quatro pontos do agente por esse caso raro. O desfecho `blocked` não serve: significa
que o contato pediu para não receber mensagens.

**Reapresentação.** Com `internalMessageId` de uma mensagem que já saiu, o handler a devolve antes de aplicar a
janela, como já faz na colisão de identificador. Recusar faria registrar como não enviada uma que chegou.

**Documento.** A W-04 ainda diz que o atendente "pode tentar manualmente", texto anterior ao canal oficial.
A entrega 3 corrige o catálogo, registrando que a exceção só vale em canal sem janela.

### Alternativas recusadas
| Alternativa | Por que não |
|---|---|
| Baixar o papel da rota oficial para `agent` | Continuaria listando modelos de outros números e não resolveria os campos do parceiro. |
| Travar a janela no adaptador do canal | Os adaptadores só transportam; a regra de janela fica fora deles (comentário em `lib/channels/adapters/meta-cloud.ts`). |
| Coluna de expiração da janela | Segunda fonte da verdade (`lib/agent-engine/guardrails/messaging-window.ts`). |

## 3. Contratos
- `GET /api/v1/conversations/[id]/templates` · `agent`+ ·
  `{ data: { templates: [{ name, language, components, slots: [{ field, label, expects }] }] } }`.
  `field` é o `slotKey` usado em `template_values`. Conversa invisível: 404. Canal sem modelos: lista vazia.
- `interpolateTemplate(body, { name, attendantName })`.
- Erro novo: `outside_messaging_window` (422) em `lib/api/errors.ts`, mensagem traduzida.

## 4. Dados
Nenhuma mudança de schema. Linhas de `meta_templates` sem `channel_session_id` (instalação antiga)
continuam listadas.

## 5. Rastreabilidade
| Requisito | Onde |
|---|---|
| RF-01, RF-02 | §2 Respostas rápidas |
| RF-03, RF-04, RNF-01 | §2 Modelos, §3 |
| RF-05 | §2 Janela, §3 |
| RF-06 | §2 Envio sem pessoa na tela |
| RF-07 | §2 Respostas rápidas |
| RNF-02 | Derivação de campos dentro de `lib/channels` |

## 6. Living System Checklist
- Entrada e saída: `/` e o aviso de janela na caixa de entrada; saída em `POST /api/v1/messages`.
- Atividade/log: o envio já passa pelo handler, que registra a mensagem; a recusa volta com `X-Request-Id`.
- Tela: menu `/`, formulário no `JanelaFechadaAviso`.
- Porta na navegação: nenhuma tela nova.
- Anti-morte: a recusa diz o que fazer (usar modelo) e o texto digitado volta ao campo.
- Laço de retorno: envio automático recusado vira aviso na Central; envio recusado mostra o motivo a quem enviou; modelo recusado pela plataforma vira mensagem `failed` na conversa.
- Mapa vivo: sem peça nova de arquitetura além de uma rota de leitura.
- `.changes/`: um fragmento por entrega (`capacidade_nova`).

## 7. Riscos
| Risco | Mitigação |
|---|---|
| Integração por token de API que hoje envia fora da janela passa a receber 422. | A plataforma já recusa esse envio; o fragmento em `.changes/` avisa. |
| `last_inbound_at` ausente fecha a janela (contato que nunca escreveu). | É a regra atual de `windowRemainingMs`; CA-11 e CA-12 cobrem. |
| Entrega real de modelo não é provável sem conta Meta. | CA-13 prova tela e API; a entrega fica declarada como não provada. |
| O nome do atendente aparece duas vezes (prefixo do canal + variável). | Aceito na decisão Q-2. |
| O aviso da Central agrupa por organização em 15 min: em rajada, só a primeira conversa ganha aviso. | Comportamento existente, mantido; cada execução segue registrada com o motivo. |
| O cliente deixa de receber o aviso de passagem quando a janela está fechada. | A plataforma já o recusava; agora o motivo fica registrado e há aviso na Central. |
| Automação que hoje falha na plataforma passa a falhar antes, com aviso crítico na Central. | É o que a W-04 pede; o fragmento em `.changes/` avisa. |
