# 02 — Design

**Verificado em:** `369f093` · **Comando:** `git rev-parse --short HEAD`
Lido no código; nada foi executado.

## 1. O que existe hoje

| Peça | Onde | Observação |
|---|---|---|
| Abas | `components/inbox/InboxFilters.tsx` (`INBOX_TABS`), `InboxLayout.tsx` (`tabToFilter`) | Fila, Minhas, Todas, Fechadas, Automático. "Fechadas" pede só `status=closed` |
| Quem manda | `fn_comando_da_conversa` (`supabase/baseline.sql`), espelho em `lib/inbox/comando-da-conversa.ts` | Conversa **com dono é `humano` mesmo finalizada** |
| Filtro da lista | `listConversationsQuerySchema` (`lib/schemas/messaging.ts`), `app/api/v1/conversations/_handler.ts` | Aceita `status` múltiplo (inclusive `resolved`, `archived`), `comando`, `exclude_finished`, `tag` |
| Terminais do `exclude_finished` | `CONVERSATION_TERMINAL_STATUSES` | `closed`, `archived` (não `resolved`) |
| Quem grava `resolved` | `lib/inbox/comando-da-conversa.ts` (comentário) | Nenhum caminho do produto; só leitores |
| Finalizar / reabrir | `ConversationHeader.tsx`, `hooks/inbox/useCloseConversation.ts`, `fn_service_status` | Finalizar não solta o dono. As duas mutações invalidam a lista, **não** os contadores |
| Arquivar | `PATCH /api/v1/conversations/[id]` (`agent`+) | A API aceita `status=archived`; não há botão |
| Contadores | `app/api/v1/conversations/counts/route.ts`, `useConversationCounts` | Atualizam a cada 30 s |
| Retorno do cliente | `fn_service_inbound`, chamada pelo trigger `fn_demanda_abre_no_inbound` | Reabre `closed`, `resolved` e `archived`: `status=open`, sem dono, atendimento novo |
| Quem solta o dono | `fn_service_inbound` e o trigger `fn_service_stamp_status` | Duas travas. Nenhuma das duas altera `department_id` |
| Prova do retorno | `tests/invariants/service-boundary.test.ts`, `tests/e2e/encerramento-atendimento.spec.ts` (está no CI) | Existem. O de banco passou a cobrir `resolved`, `archived`, dono e departamento na T3 (ver [`03-testes.md`](03-testes.md)) |
| Etiquetas da conversa | `conversations.tags`, `ConversationTagsEditor.tsx`, filtro em `InboxFilters.tsx` | Incluir, retirar e filtrar já funcionam |
| Etiquetas na lista | `ConversationListItem.tsx` | Mostrava só as do **contato**; desde a T5 mostra as da **conversa** (com a cor) e as do contato completam (Q-4) |
| Vocabulário | `organizations.settings.canonical_conversation_tags`, `GET /api/v1/conversation-tags` | Semeado pela migration 0033; **não há escritor no app** |
| Schema do vocabulário | `canonicalConversationTagsSchema` (`lib/schemas/settings.ts`) | Lista de textos, com `.catch([])` |
| Paleta com contraste | `lib/leads/cores-de-etapa.ts`, `lib/branding/contraste.ts` | Usada nas colunas do funil |
| Gravar `settings` | `app/api/v1/settings/department-isolation/route.ts`, `.../expediente/route.ts` | Leem, mesclam e gravam com o client admin; auditam |

**NÃO VERIFICADO:** se o Realtime já atualiza os contadores; como as sete abas se comportam em tela
estreita; se a ferramenta MCP de marcadores precisa mostrar cor (fora de escopo).

## 2. Decisões

### Abas
| id (`?filter=`) | Rótulo | Filtro | Contador |
|---|---|---|---|
| `unassigned` | Fila | sem mudança | sim |
| `mine` | Minhas | sem mudança | sim |
| `attending` (novo) | Em atendimento | `comando=humano`, `exclude_finished=true` | sim (campo novo `attending`) |
| `all` | Todas | sem mudança | sim |
| `closed` | Finalizadas | `status=closed,resolved` | não |
| `archived` (novo) | Arquivadas | `status=archived` | não |
| `ai` | Automático | sem mudança | sim |

`exclude_finished` é obrigatório em "Em atendimento" porque a conversa finalizada com dono continua
`humano`. Os ids existentes não mudam: link salvo continua funcionando.

### Abas em duas linhas (emenda 1)
Medido na implementação da T2, em build de produção: a barra tem 247 px em 1280×720 e 317 px em 390×844, e as
abas ocupam 433 px. Ficam cortadas três e duas abas, com a barra de rolagem escondida. O CA-15 não pega isso,
porque o clique rola a barra.

Em `InboxFilters.tsx`, a lista de abas passa a quebrar linha (`flex-wrap`), alinhada à esquerda. O componente
`components/ui/tabs.tsx` não muda: as outras telas continuam como estão.

| Alternativa | Por que não |
|---|---|
| Seta ou sombra indicando que há mais | As abas continuam escondidas |
| Rótulos menores ou menos abas | Muda o texto que a #72 pede |

### Cor da etiqueta
Chave **nova e separada**: `organizations.settings.conversation_tag_colors`, um mapa
`{ "<etiqueta>": "#rrggbb" }`, com schema Zod central ao lado do vocabulário.

| Alternativa | Por que não |
|---|---|
| Trocar o vocabulário por lista de objetos | O schema atual tem `.catch([])`: uma imagem anterior leria lista vazia (o `agent.sh` reverte a imagem, nunca o banco) |
| Tabela `tags` | Recusada na #72 |
| Cor livre | Texto ilegível; mesmo motivo da paleta do funil |

A cor continua dentro de `organizations.settings`, como a #72 decidiu.

## 3. Contratos
- `GET /api/v1/conversation-tags`: `data` continua `string[]`; as cores vão em `meta.colors`, para não
  quebrar quem já lê a rota.
- `PUT /api/v1/conversation-tags` (novo, `manager`+): `{ tags: string[], colors: Record<string, hex> }`.
  Até 50 etiquetas (limite atual); cor só da paleta; cor de etiqueta fora da lista é descartada.
  Resposta pelo `ok()`/`fail()`; auditoria `conversation.tag_vocabulary_changed` (antes e depois).
- Retirar uma etiqueta do vocabulário **não** a retira das conversas.
- `GET /api/v1/conversations/counts`: campo novo `attending`; os atuais não mudam.
- Arquivar usa o `PATCH` existente.

## 4. Dados
**Nenhuma mudança de schema, RLS ou função.** Só uma chave nova em `organizations.settings`, ausente por
padrão: quem já instalou não precisa fazer nada.

## 5. Rastreabilidade
| Requisito | Onde |
|---|---|
| RF-01 a RF-03, RNF-03 | §2 Abas |
| RF-04, RF-05, RF-06 | §3 e `ConversationHeader.tsx` |
| RF-07 | §1 (retorno do cliente) |
| RF-08, RNF-01 | §2 Cor |
| RF-09, RF-10, RNF-02 | §3 |

## 6. Living System Checklist
- **Entrada e saída:** entra pelo gerente (vocabulário) e pelo atendente (etiqueta, finalizar); sai na
  lista de conversas, no painel lateral e no filtro.
- **Log:** `conversation.tag_vocabulary_changed` e a auditoria de status já existente.
- **Tela:** Caixa de entrada e Configurações › Atendimento.
- **Porta na navegação:** `/app/inbox` e `/app/settings/atendimento` já estão em
  `lib/navigation/catalogo.ts`, que o `registry.ts` carrega; não há tela nova.
- **Anti-morte:** conversa arquivada volta sozinha quando o cliente escreve (`fn_service_inbound`).
- **Laço de retorno:** arquivou por engano, "Reabrir" devolve à fila; etiqueta retirada do vocabulário
  segue visível nas conversas, sem cor.
- **Mapa vivo:** nenhuma peça nova; `docs/architecture/encerramento-atendimento.architecture.json` é
  conferido na implementação das abas.
