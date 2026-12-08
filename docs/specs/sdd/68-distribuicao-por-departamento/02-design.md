# 02 — Design

**Verificado em:** `96beac3` · **Comando:** `git rev-parse --short HEAD`
Lido no código.

## 1. O que existe hoje

| Peça | Onde | Observação |
|---|---|---|
| Seleção de elegíveis | `lib/routing/eligibles.ts` (`loadEligibleAttendants`) | Filtra pelo departamento do **número** (#272), responsáveis do número, papel, disponibilidade, expediente e capacidade; não recebe o departamento da conversa |
| Rodízio | `lib/routing/decide.ts` | Sem elegível, reagenda com espera da configuração |
| Distribuidor | `lib/routing/worker.ts`, cron `routing-worker` | Lê a conversa sem `department_id`; abre o aviso ao esgotar `max_retries` |
| Repasse da IA | `lib/mcp/tools/handoff.ts` (`crm_request_human_handoff`) | Usa a mesma seleção; **não consulta o modo** de distribuição |
| Reserva | `fn_channel_routing_claim` (`supabase/baseline.sql`) | Revalida responsáveis, disponibilidade e capacidade; não o departamento |
| Aviso | `fn_routing_unassigned_notice` | `agent_inbox_items`, `routing_unassigned` |
| Resumo da fila | `lib/routing/queue.ts` | Usa a seleção para a organização inteira |
| Interruptor e membros | `lib/visibilidade/carregar.ts` (`carregarContexto`), `department_members` | Já usados pela transferência |
| Conversa nasce no departamento | `fn_upsert_wa_conversation` (#268) | Copia o departamento do número |
| Teste do distribuidor com Postgres | `tests/invariants/channel-routing.test.ts` | Roda `runRoutingWorker` contra o banco descartável |

**NÃO VERIFICADO:** se o adaptador de teste do invariante atende a leitura de `department_members` sem
extensão.

## 2. Decisão de design
O filtro entra na seleção, que é o ponto por onde passam o distribuidor e o repasse da IA.

O escopo `conversation_channel` ganha `departmentId: string | null`, **obrigatório**: quem chama sem
informar não compila. A seleção passa a escolher **um** departamento antes de ler os membros:
1. se `departmentId` não é nulo, lê o interruptor (`carregarContexto`); ligado, vale o da conversa;
2. senão, vale o do número, como hoje;
3. os membros do departamento escolhido são lidos uma vez, filtrando por organização, e cruzados com os
   responsáveis do número, se houver.

O departamento da conversa **substitui** o do número, não se soma a ele: somar deixaria elegível só quem é
dos dois. Os testes que o #272 pôs em `eligibles.test.ts` continuam valendo sem edição.

Falha de leitura lança erro. O distribuidor já reagenda quando a seleção lança.

O escopo `organization_summary` não muda.

| Alternativa | Por que não |
|---|---|
| Conferir em `fn_channel_routing_claim` | Migration; a escolha continuaria considerando quem não pode receber |
| Filtrar só no distribuidor | O repasse da IA ficaria de fora |
| Cadastrar a lista de responsáveis do número a partir do departamento | Duplica `department_members` e desatualiza |

## 3. Contratos
```ts
type RoutingScope =
  | { kind: "conversation_channel"; channelSessionId: string; departmentId: string | null }
  | { kind: "organization_summary" };
```
Nenhuma rota, resposta ou ferramenta MCP muda de formato.

## 4. Dados
Nenhuma mudança de schema.

## 5. Rastreabilidade
| Requisito | Onde |
|---|---|
| RF-01, RF-02, RF-05, RF-06, RNF-02 | `eligibles.ts` (§2) |
| RF-03 | `worker.ts`, sem mudança de regra |
| RF-04 | `handoff.ts` passa o departamento |
| RNF-01 | §4 |

## 6. Living System Checklist
- **Entrada e saída:** entra pelo evento `conversation.routing_requested` e pelo repasse da IA; sai como
  atribuição ou como fila.
- **Log:** `conversation_assignment_events` e o `outcome` gravado no `event_log`.
- **Tela:** caixa de entrada (dono ou Fila) e Central de avisos.
- **Porta na navegação:** nenhuma tela nova.
- **Anti-morte:** sem elegível, o evento é reagendado e o aviso é aberto.
- **Laço de retorno:** departamento sem ninguém disponível vira aviso ao gerente, que ajusta equipe ou
  responsáveis.
- **Mapa vivo:** `docs/architecture/roteamento-por-canal.architecture.json` ganha a leitura de
  `department_members`.
