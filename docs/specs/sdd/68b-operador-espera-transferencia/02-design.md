# 02 — Design

**Verificado em:** `14209ed` · **Comando:** `git rev-parse --short HEAD`
Lido no código. O que não foi lido está marcado **NÃO VERIFICADO**.

## 1. O que existe hoje

| Peça | Onde | Observação |
|---|---|---|
| Gravar disponibilidade | `PATCH /api/v1/attendants/availability/[user_id]` | `agent+`; o próprio usuário muda a sua (`isSelf`); faz upsert; liga `last_heartbeat_at`; audita `attendant.availability_changed` |
| Ler disponibilidade | `GET /api/v1/attendants/availability`, `hooks/team/useAttendants.ts` | Lista a organização inteira (`agent+`), com `is_available` e `last_heartbeat_at` |
| Único interruptor na tela | `app/app/team/_components/AttendantsClient.tsx` (`Switch`, só com `canManage`) | `app/app/team/page.tsx` declara que o atendente comum não tem tela para a própria disponibilidade |
| Critério de "online" | `isHeartbeatStale` em `lib/routing/eligibility.ts`, `HEARTBEAT_TIMEOUT_MINUTES = 15` | O mesmo do roteador e da Equipe |
| Menu do usuário | `components/shell/UserMenu.tsx`, dentro de `TopBar` (`AppShell`) | Está em toda tela do app |
| Linha de disponibilidade | `attendant_availability` (`baseline.sql`) | Primeira gravação nasce com `capacity = 5` e `is_available` dado pelo PATCH |
| Espera na lista | `components/inbox/ConversationListItem.tsx` (`waitingLabel`) | Só com `queuePosition` (aba Fila); usa `last_inbound_at ?? created_at`; não olha resposta; sem cor |
| Campos da conversa | `lib/types/messaging.ts` (`last_inbound_at`, `last_outbound_at`) | Já chegam à lista |
| Quem comanda | `lib/inbox/comando-da-conversa.ts` (`comandoDaConversa`) | `quem`: `humano`, `aguardando`, `ninguem`, `automatico`, `encerrada` |
| Atualização em tempo real da lista | `hooks/inbox/useConversationsRealtime.ts` | `postgres_changes`, herda a RLS |
| Transferir para colega | `POST /api/v1/conversations/[id]/transfer`, `components/inbox/ReassignDialog.tsx` | Motivo opcional; usa `fn_conversation_assign` (`reason='transfer'`); grava atividade `conversation_transferred` com o motivo; audita |
| Regra B de #67 na transferência | `lib/departamentos/transferencia-entre-setores.ts` | `agent` não passa conversa para quem é de fora do setor dela; manager/admin passam |
| Trava de setor no banco | `fn_guard_department_change` (`baseline.sql`) | `department_id` de conversa só muda por manager/admin (ou sem JWT) |
| Trava do dono no banco | `fn_guard_assignee_department` | Com isolamento ligado, abaixo de manager não se atribui a quem é de fora do setor |
| Distribuição ao liberar | `trg_routing_assignment_changed` → `fn_request_channel_routing` | Mudar `assigned_to_user_id` (ou `status`) pede nova distribuição |
| Setor que vale | `lib/routing/eligibles.ts:47-54` | Isolamento ligado: o da conversa; desligado: o do número |
| Evento de atribuição | `conversation_assignment_events` | `reason in ('claim','transfer','release','routing','handoff')` |

**Não existe:** controle de disponibilidade do próprio atendente; cor/limiar de espera; rota ou tela para
mudar o departamento de uma conversa.

**NÃO VERIFICADO:** se `useConversationsRealtime` mescla a linha inteira no cache (e com isso entrega
`last_outbound_at` novo sem recarregar). O item T2 começa por essa leitura; se não mesclar, o ajuste é parte da T2.

## 2. Decisão de design
Três entregas, três PRs, nenhuma depende da outra. Todas sem schema.

### 2.1 Controle de presença (T1)
Um item no `UserMenu`, acima de "sair": **Online / Offline**, com a bolinha de estado no avatar. Em toda tela,
sem rota nova.

- **Ler:** `useAttendants` já traz a lista; o controle procura a linha do próprio `user_id`. Estado =
  `is_available && !isHeartbeatStale(last_heartbeat_at, agora)` (RF-02). Sem linha: Offline.
- **Gravar:** `useUpdateAvailability` com `{ is_available }` no PATCH **existente**, para o próprio id. Atualização
  otimista; em erro, volta ao anterior e mostra `showApiError` (RF-04). O toast "Atendente atualizado." do hook é
  texto de gerente; o controle usa o próprio, curto.
- **Quem vê:** `roleAtLeast(role, "agent")` e `!user.support`, a mesma regra do heartbeat (RF-05).
- **Audit:** o PATCH já audita a mudança, que é a mutação com efeito.
- **Interação com o heartbeat (#310):** ligar grava `last_heartbeat_at = agora`; o ping de 60 s o mantém.

### 2.2 Espera (T2)
Função pura em `lib/inbox/espera.ts`:

```ts
const LIMIAR_AMARELO_MIN = 5;
const LIMIAR_VERMELHO_MIN = 15;
esperaDaConversa(c, agora): { minutos: number; nivel: "verde" | "amarelo" | "vermelho" } | null
```

- `null` quando não espera: fechada, sem `last_inbound_at`, `last_outbound_at >= last_inbound_at`, ou
  `comandoDaConversa(...).quem` é `automatico` ou `encerrada` (RF-06, RF-10).
- Fronteiras: abaixo de 5 → verde; de 5 a 15 inclusive → amarelo; acima de 15 → vermelho (CA-06).
- **Componente** `components/inbox/EsperaBadge.tsx`: ponto colorido + "há 7 min", com `aria-label`. Cores pelos
  tokens do tema (`--color-success`, `--color-warning`, `--color-error`, em `app/globals.css`), nunca hex solto
  (`tests/unit/tailwind-tokens.test.ts`). **NÃO VERIFICADO:** se os três já têm ponte no `@theme inline` para
  virar utilitário; a T2 confere e, se faltar, acrescenta a ponte.
- **Relógio:** um `setInterval` de 30 s em um único hook compartilhado pela lista (um timer, não um por linha),
  que só atualiza `agora` (RF-09). Sem consulta.
- **Sumir ao responder:** a resposta grava `last_outbound_at`; o Realtime atualiza a linha no cache (RF-08).
  Vale a ressalva do "NÃO VERIFICADO" acima.
- **Onde aparece:** no lugar do `waitingLabel` da aba Fila e também nas conversas atribuídas ("Minhas" e as
  demais abas). O texto "Aguardando há…" da Fila é substituído pelo badge, para não haver duas medidas.
- **Ordenação** não muda: a Fila já ordena por espera no servidor.

### 2.3 Transferência para setor (T3)
Estende `POST /api/v1/conversations/[id]/transfer`: o corpo aceita **`to_user_id` ou `to_department_id`**
(exatamente um; `refine` no schema `transferConversationSchema`).

Caminho do setor (`to_department_id`):
1. `requireRole("manager")` (RF-12, CA-12). `agent` recebe 403 `forbidden_role`.
2. Isolamento ligado? Lê `carregarContexto(...).setorLigado`; desligado → 422 (RF-13, CA-15). Falha de leitura →
   500 (falha fechada).
3. O departamento existe, é da organização e está ativo (`departments`, filtrado por `organization_id`); senão
   404/422 (CA-13).
4. Lê a conversa (client de sessão, RLS) para ter `assigned_to_user_id` e o setor anterior.
5. **Troca o setor primeiro:** `update conversations set department_id = X` (client de sessão; a trava de setor
   passa porque é manager+). Conversa que o gerente não enxerga: a RLS devolve vazio → 404.
6. **Depois libera o dono:** `fn_conversation_assign(..., p_to_user_id => null, p_reason => 'release')`, que grava
   o evento e dispara `trg_routing_assignment_changed`; a distribuição da spec A escolhe entre os membros de X.
   Se a conversa já estava sem dono, este passo é pulado e o pedido de distribuição é feito pela mesma função
   que o trigger usa. **NÃO VERIFICADO:** se `fn_conversation_assign` aceita `p_to_user_id = null` com
   `reason='release'`; o trecho lido (`baseline.sql`, `if p_to_user_id is not null then`) indica que sim. A T3
   confirma lendo a função inteira antes de codar; se não aceitar, a rota `release` existente
   (`app/api/v1/conversations/[id]/release`) é o caminho.
7. **Falha no passo 6:** devolve o setor anterior (`update ... set department_id = <anterior>`) e responde 500
   (CA-14). Se o desfazer falha, loga com `requestId` e responde 500 com a mensagem de estado parcial.
8. **Registro:** `registrarTrocaDeComando` com `tipo: "conversation_transferred"`, motivo canônico em português
   ("Transferiu a conversa para o setor Financeiro: motivo") e `payload: { to_department_id }` (RF-14);
   `audit("conversation.transferred", metadata: { to_department_id, from_department_id, note })`.
9. Evento `conversation.transferred` no bus, como na transferência para colega.

O `agent` continua transferindo só para colega (regra B existente); a decisão `decidirTransferenciaEntreSetores`
não muda.

**Tela:** o `ReassignDialog` ganha uma escolha "Colega / Setor". Em "Setor": lista de departamentos (só com
isolamento ligado e papel manager+), motivo opcional, e um aviso se `loadEligibleAttendants` do destino estiver
vazio (RF-15). O aviso vem de uma leitura barata de `department_members` + `attendant_availability` já exposta
pelo `GET /api/v1/attendants/availability` (cruzando no cliente); sem consulta nova.
**NÃO VERIFICADO:** se `GET /api/v1/departments` devolve o que o diálogo precisa (id, nome, se está ativo).

## 3. Schema, RLS, API e `.changes/`
- **Schema/RLS:** nenhuma mudança (RNF-01). Sem migration, sem apêndice no `baseline.sql`, sem linha no MANIFEST.
- **API:** `transferConversationSchema` aceita `to_department_id`; resposta e status existentes mantidos para o
  caso do colega. Documento `docs/specs/` da API atualizado se o contrato estiver descrito lá.
- **`.changes/`:** T1 `capacidade_nova`; T2 `capacidade_nova`; T3 `capacidade_nova`. Nenhuma `exige_acao`.
- **Audit:** T1 pelo PATCH existente; T3 novo `to_department_id` na ação existente. Nada auditado por minuto.
- **Rate limit / Zod:** a rota já valida o corpo com Zod; sem rota pública nova.

## 4. Alternativa descartada (por ora)
Função `fn_conversation_transfer_department` atômica (troca setor, libera dono e grava o evento numa transação).
É melhor tecnicamente, mas é schema: pela regra da #68 exige proposta no issue e aprovação do dono antes de
qualquer migration. Fica como Q-1; a tela e a rota não mudariam de contrato, só o miolo.

## 5. Prova pela tela
Cada entrega tem spec Playwright, em ambiente fresco estilo VPS (banco do `baseline.sql` + `bootstrap-owner`,
`next build` + `next start`, sem envs opcionais), com evidência em `.superpowers/evidence/`. Ver `03-testes.md`.

## 6. Living System Checklist
- **Entrada e saída:** T1 entra pelo clique e sai como `attendant_availability` (rodízio e Equipe leem). T2 entra
  por `last_inbound_at`/`last_outbound_at` e sai como badge. T3 entra pelo diálogo e sai como conversa no setor +
  pedido de distribuição.
- **Log:** `api_audit_log` (`attendant.availability_changed`, `conversation.transferred`),
  `conversation_assignment_events` (release) e a atividade `conversation_transferred` na timeline.
- **Tela:** menu do usuário (T1), lista da caixa de entrada (T2), diálogo "Transferir conversa" (T3).
- **Porta na navegação:** nenhuma tela nova; T1 vive no `UserMenu` (toda tela). Nada a declarar em
  `lib/navigation/registry.ts`.
- **Anti-morte:** T1: o heartbeat (#310) mantém Online e o cron derruba só quem sumiu. T2: o relógio se
  atualiza sozinho e a espera nunca "congela". T3: setor sem ninguém vira fila e aviso da spec A, nunca
  conversa perdida; falha parcial é desfeita.
- **Laço de retorno:** a espera vermelha é o sinal que o gerente usa para ligar gente, mudar o setor ou
  redistribuir; o aviso de setor vazio do diálogo fecha o laço da transferência.
- **Mapa vivo:** `docs/architecture/roteamento-por-canal.architecture.json` ganha a aresta "transferência para
  setor → pedido de distribuição" (T3), e `escalacao-ciclo-humano.architecture.json` a leitura de
  disponibilidade pelo menu (T1).
