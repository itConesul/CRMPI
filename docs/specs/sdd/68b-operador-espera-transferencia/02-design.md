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
| Transferir para colega | `POST /api/v1/conversations/[id]/transfer`, `components/inbox/ReassignDialog.tsx` | Hoje o motivo é opcional (`reason` em `transferConversationSchema`, `lib/schemas/messaging.ts:129`); passa a obrigatório (RF-11); usa `fn_conversation_assign` (`reason='transfer'`); grava atividade `conversation_transferred` com o motivo; audita |
| Regra B de #67 na transferência | `lib/departamentos/transferencia-entre-setores.ts` | `agent` não passa conversa para quem é de fora do setor dela; manager/admin passam |
| Trava de setor no banco | `fn_guard_department_change` (`baseline.sql`) | `department_id` de conversa só muda por manager/admin (ou sem JWT) |
| Trava do dono no banco | `fn_guard_assignee_department` | Com isolamento ligado, abaixo de manager não se atribui a quem é de fora do setor |
| Distribuição ao liberar | `trg_routing_assignment_changed` → `fn_request_channel_routing` | Mudar `assigned_to_user_id` (ou `status`) pede nova distribuição |
| Expediente da organização | `lib/expediente/expediente.ts` (`dentroDoExpediente`, `proximaAbertura`), `lib/expediente/carregar.ts` (`carregarExpediente`, sob RLS, falha aberta) | Existe a pergunta "agora está dentro?"; **não existe** "quantos minutos de expediente entre dois instantes". Nenhuma das duas é lida pela lista |
| Setor que vale | `lib/routing/eligibles.ts:47-54` | Isolamento ligado: o da conversa; desligado: o do número |
| Evento de atribuição | `conversation_assignment_events` | `reason in ('claim','transfer','release','routing','handoff')` |

**Não existe:** controle de disponibilidade do próprio atendente; cor/limiar de espera; contagem de minutos de
expediente entre dois instantes; rota ou tela para mudar o departamento de uma conversa.

**NÃO VERIFICADO:** se `useConversationsRealtime` mescla a linha inteira no cache (e com isso entrega
`last_outbound_at` novo sem recarregar). O item T2 começa por essa leitura; se não mesclar, o ajuste é parte da T2.

## 2. Decisão de design
Três entregas, três PRs, nenhuma depende da outra. T1 e T2 sem schema; a T3 traz a função atômica de transferência (Q-1).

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
esperaDaConversa(c, agora, expediente): {
  minutos: number;          // minutos DE EXPEDIENTE desde a última mensagem sem resposta (decide a cor)
  corridos: number;         // minutos corridos, só para o texto ao lado (DT-03)
  nivel: "verde" | "amarelo" | "vermelho";
} | null
```

- **Minutos de expediente (DT-03, RF-07).** Função pura nova, ao lado de `dentroDoExpediente` em
  `lib/expediente/expediente.ts`, que soma os minutos de expediente entre dois instantes **reusando as mesmas janelas e a
  mesma virada de dia** (`isWithinSchedule`), para nunca existirem duas definições de expediente. O custo é por
  dia × janela, **não por minuto**: uma espera de 62 h não pode virar 3 720 iterações por linha a cada 30 s.
  Sem expediente (`null`), `minutos = corridos` (RF-07). O expediente é o **da organização**, pela nota da DT-03.
- **De onde o expediente chega à tela.** `carregarExpediente` é de servidor. **NÃO VERIFICADO:** se algum payload ou
  hook que a lista já usa traz `organizations.settings.business_hours`. A T2 começa por essa leitura e escolhe o
  portador (a organização já vem sob RLS `orgs_select`); não muda schema. Se a leitura falhar, a lista cai para
  tempo corrido e registra o aviso, como `carregarExpediente` já faz.
- `null` quando não espera: fechada, sem `last_inbound_at`, `last_outbound_at >= last_inbound_at`, ou
  `comandoDaConversa(...).quem` é `automatico` ou `encerrada` (RF-06, RF-10).
- Fronteiras, sobre `minutos` (de expediente): abaixo de 5 → verde; de 5 a 15 inclusive → amarelo; acima de 15 →
  vermelho (CA-06). Fora do expediente `minutos` não cresce, então a cor não muda.
- **Componente** `components/inbox/EsperaBadge.tsx`: ponto colorido + "há 7 min", e ao lado o tempo corrido quando
  difere (ex.: "62 h corridas"), com `aria-label` que traz os dois. Cores pelos
  tokens do tema (`--color-success`, `--color-warning`, `--color-error`, em `app/globals.css`), nunca hex solto
  (`tests/unit/tailwind-tokens.test.ts`). **NÃO VERIFICADO:** se os três já têm ponte no `@theme inline` para
  virar utilitário; a T2 confere e, se faltar, acrescenta a ponte.
- **Relógio:** um `setInterval` de 30 s em um único hook compartilhado pela lista (um timer, não um por linha),
  que só atualiza `agora` (RF-09). Sem consulta de conversa; o expediente é lido uma vez e reaproveitado.
- **Sumir ao responder:** a resposta grava `last_outbound_at`; o Realtime atualiza a linha no cache (RF-08).
  Vale a ressalva do "NÃO VERIFICADO" acima.
- **Onde aparece:** no lugar do `waitingLabel` da aba Fila e também nas conversas atribuídas ("Minhas" e as
  demais abas). O texto "Aguardando há…" da Fila é substituído pelo badge, para não haver duas medidas.
- **Ordenação** não muda: a Fila já ordena por espera no servidor.

### 2.3 Transferência para setor (T3)
Estende `POST /api/v1/conversations/[id]/transfer`: o corpo aceita **`to_user_id` ou `to_department_id`**
(exatamente um; `refine` no schema `transferConversationSchema`).

**Nota obrigatória nos dois caminhos (RF-11, RF-12, CA-18).** `reason` passa de `optional()` a obrigatório
(`trim().min(1).max(500)`), tanto para `to_user_id` quanto para `to_department_id`. O `ReassignDialog` marca o campo como
obrigatório e desabilita o confirmar sem ele. A DT-02 muda no mesmo PR (ver `05-revisao.md`).

Caminho do setor (`to_department_id`):
1. `requireRole("manager")` (RF-12, CA-12). `agent` recebe 403 `forbidden_role`.
2. `department_isolation` ligado? Lê `carregarContexto(...).setorLigado`; desligado → 422 (RF-13, CA-15). Falha de
   leitura → 500 (falha fechada). **NÃO VERIFICADO:** se `department_isolation_required` (`lib/api/errors.ts:59`) é o
   código certo para esta recusa; a T3 confere o uso atual antes de reaproveitá-lo.
3. O departamento existe, é da organização e está ativo (`departments`, filtrado por `organization_id`); senão
   404/422 (CA-13).
3a. **Alcance do gerente (RF-12, CA-19).** O destino tem de estar numa unidade a que o chamador tem acesso; o
   administrador passa em todas. **NÃO VERIFICADO:** a função que expõe as unidades de uma pessoa (a regra mora na
   spec 263 e em `docs/piloto/hierarquia-e-acesso.md`); a T3 lê e reaproveita, sem reimplementar. Com `unit_access`
   desligado vale a Q-6.
4. Lê a conversa (client de sessão, RLS) para ter `assigned_to_user_id` e o setor anterior.
5. **Chama `fn_conversation_transfer_department`** (Q-1: atômica). Numa transação só ela confere a organização e que o
   chamador é manager+, troca `department_id` para X, libera o dono e grava o evento de atribuição, de modo que
   `trg_routing_assignment_changed` e a distribuição da spec A escolham entre os membros de X. Conversa que o
   gerente não enxerga: a rota lê antes com o cliente de sessão (RLS) e devolve 404.
6. **Se a função falha em qualquer ponto**, a transação inteira é desfeita (CA-14): setor e dono ficam como
   estavam, a rota responde erro, e não existe "estado parcial" a tratar no código. A função é `security definer`,
   só `service_role`, com os DOIS revokes (`from public, anon`); a rota resolve ator e organização de fonte
   confiável, nunca do corpo. **NÃO VERIFICADO:** como `fn_conversation_assign` trata `p_to_user_id = null` com
   `reason='release'` (o trecho lido, `if p_to_user_id is not null then`, indica que aceita); a T3 lê a função
   inteira antes de escrever a nova, e reaproveita o corpo dela em vez de duplicar regra.
7. **Setor igual ao atual** não é transferência: a função devolve a conversa sem mudar nada, e a rota responde 200
   com `changed: false`.
8. **Registro:** `registrarTrocaDeComando` com `tipo: "conversation_transferred"`, motivo canônico em português
   ("Transferiu a conversa para o setor Financeiro: motivo") e `payload: { to_department_id }` (RF-14);
   `audit("conversation.transferred", metadata: { to_department_id, from_department_id, note })` (o `note` é a nota
obrigatória).
9. Evento `conversation.transferred` no bus, como na transferência para colega.

O `agent` continua transferindo só para colega (regra B existente); a decisão `decidirTransferenciaEntreSetores`
não muda.

**Tela:** o `ReassignDialog` ganha uma escolha "Colega / Setor". Em "Setor": lista de departamentos (só com
`department_isolation` ligado e papel manager+, e só os das unidades a que a pessoa tem acesso), nota obrigatória, um
aviso quando o destino tira a conversa da vista de quem transfere (RF-17, CA-20) e um aviso se
`loadEligibleAttendants` do destino estiver vazio (RF-15). O aviso vem de uma leitura barata de `department_members` + `attendant_availability` já exposta
pelo `GET /api/v1/attendants/availability` (cruzando no cliente); sem consulta nova.
**NÃO VERIFICADO:** se `GET /api/v1/departments` devolve o que o diálogo precisa (id, nome, se está ativo).

## 3. Schema, RLS, API e `.changes/`
- **Schema/RLS:** T1 e T2, nenhuma mudança. **T3:** a função `fn_conversation_transfer_department`, pela tripla completa (migration com o próximo número livre, apêndice idempotente no `baseline.sql` ANTES do bloco de varredura anon, linha no MANIFEST) e `lib/database.types.ts` regenerado. Nenhuma tabela nova.
- **API:** `transferConversationSchema` aceita `to_department_id`; resposta e status existentes mantidos para o
  caso do colega. Documento `docs/specs/` da API atualizado se o contrato estiver descrito lá.
- **`.changes/`:** T1 `capacidade_nova`; T2 `capacidade_nova`; T3 `exige_acao`, porque a nota obrigatória em `POST /api/v1/conversations/[id]/transfer` é incompatível
  com quem chama sem `reason` (RF-11, CA-21). O fragmento diz ao operador: "quem integra por token e transfere conversa
  precisa passar a enviar `reason`; a tela já pede a nota". T1 e T2 seguem sem `exige_acao`.
- **Audit:** T1 pelo PATCH existente; T3 novo `to_department_id` na ação existente. Nada auditado por minuto.
- **Rate limit / Zod:** a rota já valida o corpo com Zod; sem rota pública nova.

## 4. Alternativa descartada
Duas gravações com ordem fixa (troca o setor, depois libera o dono) e desfazer em código. Dispensava schema, mas
deixava uma janela, rara porém real, com o setor novo e o dono antigo, que é furo de visibilidade num produto que
prioriza a regra organização → unidade → departamento → funil. O dono escolheu a função atômica em 2026-12-13 (Q-1).
Pela regra da #68, a migration só começa com a proposta de schema aprovada no issue.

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
