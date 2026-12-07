# 02 — Design

**Verificado em:** `8df4111` · por leitura de código; o sistema não foi executado.

## 1. O que existe hoje (verificado)
| Peça | Onde | Observação |
|---|---|---|
| Envio | `app/api/v1/messages/_handler.ts` | Barra contato bloqueado. Busca a conversa só pelo `id`: com cliente admin, quem chama garante a organização. Não confere a janela de 24 h. |
| Canal desconectado | `_handler.ts`, `lib/automation/desfecho-do-envio.ts` | A mensagem fica `queued`; o resgate só alcança `sent_via='ai'`. Texto de pessoa em `queued` não tem quem o retome. |
| Bus de eventos | `event_log` no `baseline.sql` | Estados `pending, processing, done, dead`: não há "cancelado". |
| Agenda do agente | `cron_jobs` no `baseline.sql` | `job_kind` restrito a turnos do agente. |
| Disparadores | `docker/scheduler/entrypoint.sh` | Crons por minuto chamando `app/api/v1/cron/*`. |
| Claim atômico em cron | `app/api/v1/cron/snooze-watcher/route.ts` | `update` condicional como trava. |
| Janela de envio do número | `lib/automation/janela-do-canal.ts` (`knobsDoCanal`), `lib/agent-engine/pacing/engine.ts` (`janelaDeEnvioAberta`, `proximaAberturaDaJanela`) | Fuso da organização e domingo configurável. |
| Janela de 24 h | `lib/channels/janela.ts` (`estadoDaJanela`) | Calculada de `last_inbound_at`. |
| Visibilidade | `fn_can_view_conversation` e a policy de `conversations` | Policies dependentes usam `exists` sobre a conversa. |
| Visibilidade sem RLS | `lib/visibilidade/carregar.ts` (`carregarContexto`, `carregarAtores`), `regra.ts` (`podeVerConversa`) | A regra para código de servidor. `carregarAtores` dá papel nulo a quem perdeu o vínculo. O #272 (aberto) acrescenta unidades e muda os parâmetros do carregamento. |
| Chave composta | índice `conversations_id_organization_id_key` | Permite FK `(conversation_id, organization_id)`. |
| Anonimização | triggers `after update of is_anonymized on contacts` no `baseline.sql` | Cada domínio novo pendura o seu. |
| Avisos | `lib/inbox/aviso-de-conversa.ts`, kind `message_send_stuck` | Aviso ligado à conversa. |

**NÃO VERIFICADO:** se a exportação LGPD deve incluir mensagem agendada e não enviada; quem, por papel e
setor, enxerga o aviso na Central; o comportamento do handler com cliente admin e ator `user`.

## 2. Decisão de design
Tabela própria, porque a agendada precisa de estado (inclusive cancelada), listagem por conversa e regra
de visibilidade.

**Escrita só pelo servidor.** A rota confere a conversa com o cliente de sessão (a RLS decide) e grava com
o cliente admin, filtrando a organização do cookie.

**Disparo.** Cron `app/api/v1/cron/scheduled-messages`, a cada minuto:
1. encerra como falha o que está `sending` há mais de 5 min, sem reenviar;
2. reivindica cada vencida com `update ... where status = 'pending'`;
3. confere RF-14, RF-15 e RF-17. A visibilidade do autor sai de `carregarContexto`, `carregarAtores` e
   `podeVerConversa`, porque o cliente admin não passa pela RLS. Se essa leitura falhar, nada é enviado e a
   linha volta a `pending` para a próxima rodada;
4. envia por `sendMessageHandler` com `actor = { type: "user", id: autor }`;
5. `sent`, `delivered` ou `read` vira `sent`; o resto, inclusive `queued`, vira falha.

A conferência de janela é feita pelo próprio disparador, então não depende da spec A.

**Cliente respondeu** é calculado (`last_inbound_at > created_at`), sem trigger nem coluna: o aviso na
conversa já mostra que a pendente não vai sair.

**Avisos.** Um por agendada que não saiu, sem o agrupamento de 15 min das automações: o volume é baixo e
cada um é uma promessa de alguém.

### Alternativas recusadas
| Alternativa | Por que não |
|---|---|
| `event_log` com `next_attempt_at` (sugestão da #71) | Sem estado "cancelado", lido só pelo servidor, e o dreno repete em caso de erro. |
| `cron_jobs` | Feito para turnos do agente. |
| Linha em `messages` com envio futuro | Apareceria na conversa como mensagem existente e contaria em métricas. |

## 3. Contratos
- `POST /api/v1/conversations/[id]/scheduled-messages` · `{ body, scheduled_for }` · `agent`+.
  Recusas 422: `scheduled_for_invalid`, `outside_send_window` (com `next_opening`), `outside_messaging_window`.
- `GET` na mesma rota: pendentes da conversa.
- `DELETE /api/v1/conversations/[id]/scheduled-messages/[scheduledId]`: cancela; 409 se não está `pending`.
- Disparador: Bearer `INTERNAL_CRON_SECRET`, como os demais crons.

## 4. Dados (proposta de schema, para aprovação na #71)
Tabela nova `public.scheduled_messages`:

| Coluna | Tipo e regra |
|---|---|
| `id` | uuid, chave |
| `organization_id` | uuid não nulo, FK `organizations`, cascade |
| `conversation_id` | uuid não nulo; FK composta `(conversation_id, organization_id)` para `conversations`, cascade |
| `author_user_id` | uuid, FK `auth.users`, `set null` |
| `body` | text, 1 a 4096; nulo só depois de anonimização |
| `scheduled_for` | timestamptz não nulo |
| `status` | text com check: `pending`, `sending`, `sent`, `failed`, `cancelled` |
| `outcome_reason` | text: por que não saiu |
| `message_id` | uuid, FK `messages`, `set null` |
| `claimed_at`, `finished_at`, `created_at`, `updated_at` | timestamptz |

- Índices: `(scheduled_for) where status in ('pending','sending')` e `(organization_id, conversation_id)`.
- RLS: só `select` para `authenticated`, com `agent`+ e conversa visível. Sem `insert`, `update` ou
  `delete` para `authenticated` nem `anon`.
- Trigger de anonimização no padrão existente, com `revoke execute` de `public` e `anon`.
- Migration com o próximo número livre no momento da implementação, apêndice idempotente no
  `baseline.sql` (antes da varredura de `anon`), linha no `MANIFEST.md` e `database.types.ts`.
- Em quem já instalou: tabela vazia criada pelo `update.sh`; nada a corrigir antes.
- Contato mesclado: a tabela aponta só para a conversa, então acompanha o que for repontado.

## 5. Rastreabilidade
| Requisito | Onde |
|---|---|
| RF-11, RF-13, RNF-11 | §2 Escrita, §3, §4 |
| RF-12, RF-14 a RF-17 | §2 Disparo |
| RF-18 | §3 |
| RF-19, RNF-12 | §4 |
| RNF-13 | §3, §6 |

## 6. Living System Checklist
- Entrada e saída: botão de agendar no campo de resposta; saída pelo `sendMessageHandler`.
- Atividade/log: auditoria ao criar e cancelar; log estruturado do disparador.
- Tela: aviso das pendentes na conversa.
- Porta na navegação: nenhuma tela nova.
- Anti-morte: linha presa em `sending` é encerrada com aviso; nenhuma agendada fica sem desfecho.
- Laço de retorno: o que não saiu vira aviso na Central, com a conversa.
- Mapa vivo: o disparador entra em `docs/architecture/` ligado a `scheduled_messages` e ao envio.
- `.changes/`: `capacidade_nova`.

## 7. Riscos
| Risco | Mitigação |
|---|---|
| Mensagem em `queued` fica na conversa depois de a agendada virar falha. | O aviso explica; se o canal um dia retomar texto de pessoa, revisar o CA-28. |
| O #272 muda o carregamento do ator antes ou depois desta entrega. | A T1 começa com ele na `develop`; a varredura `carregar-ator-recebe-contexto` dele cobra o chamador novo. |
| Disparador parado: nada sai. | Roda no mesmo `scheduler` dos demais; o atraso respeita a janela (RF-17) e RF-14 é reconferido. |
| Envio agendado silencia a IA por 5 min, como qualquer resposta de pessoa. | Aceito: é uma resposta de pessoa. |
| O texto fica duplicado entre a agendada e a mensagem enviada. | A anonimização alcança os dois (RF-19). |
