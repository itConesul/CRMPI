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
| Trava da IA | `lib/agent-engine/guardrails/before-send.ts` | Já usa `isWindowOpen`. |
| Lista de modelos (oficial) | `app/api/v1/channels/templates/route.ts` | **Exige `admin`.** O aviso da caixa de entrada usa esta rota. Não filtra por número. |
| Lista de modelos (parceiro) | `app/api/v1/channels/partner/templates/route.ts` | Sem checagem de papel; filtra pela conexão de parceiro, não pela da conversa; **não devolve `slots`**. |
| Variáveis do modelo | `lib/channels/meta/template-contract.ts`, `build-components.ts` (`slotKey`) | `template_values` já é aceito pelo envio e conferido por `lib/channels/conferir-definicao.ts`. |
| Preenchimento na tela | `JanelaFechadaAviso.tsx` | Não preenche. Manda "envie por Conexões → Templates", mas nenhuma outra tela envia modelo. |
| Prévia renderizada | `lib/channels/meta/render-template.ts` | Indexa o valor só pela chave: `{{1}}` do cabeçalho e do corpo colidem. |

**NÃO VERIFICADO:** comportamento em execução de cada item; o que `agent` vê hoje no aviso quando a rota
devolve 403 (pela leitura, "Nenhum modelo aprovado ainda"); se um canal oficial de teste, sem conta Meta,
sustenta o E2E do CA-13.

## 2. Decisão de design
**Respostas rápidas.** O `Composer` passa a controlar o item ativo do `TemplateMenu` com `teclaNoMenu`,
como no `@`. `interpolateTemplate` recebe também o nome do atendente, que o `InboxLayout` já tem em `useAuth`.

**Modelos.** Rota nova por conversa. O número e o canal saem da conversa, lida com o cliente de sessão
(a RLS aplica organização e setor). Devolve só os aprovados daquele número, com os campos a preencher.
O aviso passa a usá-la, o que vale para os dois canais com janela sem a tela saber qual é.

**Janela.** O handler passa a ler `last_inbound_at` e, para `actor.type = "user"` e `type` diferente de
`template`, aplica `estadoDaJanela` antes de inserir a mensagem.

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
| RNF-02 | Derivação de campos dentro de `lib/channels` |

## 6. Living System Checklist
- Entrada e saída: `/` e o aviso de janela na caixa de entrada; saída em `POST /api/v1/messages`.
- Atividade/log: o envio já passa pelo handler, que registra a mensagem; a recusa volta com `X-Request-Id`.
- Tela: menu `/`, formulário no `JanelaFechadaAviso`.
- Porta na navegação: nenhuma tela nova.
- Anti-morte: a recusa diz o que fazer (usar modelo) e o texto digitado volta ao campo.
- Laço de retorno: envio recusado mostra o motivo a quem enviou; modelo recusado pela plataforma vira mensagem `failed` na conversa.
- Mapa vivo: sem peça nova de arquitetura além de uma rota de leitura.
- `.changes/`: um fragmento por entrega (`capacidade_nova`).

## 7. Riscos
| Risco | Mitigação |
|---|---|
| Integração por token de API que hoje envia fora da janela passa a receber 422. | A plataforma já recusa esse envio; o fragmento em `.changes/` avisa. |
| `last_inbound_at` ausente fecha a janela (contato que nunca escreveu). | É a regra atual de `windowRemainingMs`; CA-11 e CA-12 cobrem. |
| Entrega real de modelo não é provável sem conta Meta. | CA-13 prova tela e API; a entrega fica declarada como não provada. |
| O nome do atendente aparece duas vezes (prefixo do canal + variável). | Q-2. |
