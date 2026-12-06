# 05 — Revisão e aprovação

## Perguntas (cada uma com a recomendação da spec; **todas decididas pelo dono em 2026-11-30**, ver "Decisões")
O texto das perguntas e das recomendações abaixo é o **original**. Onde o dono decidiu diferente (Q-1, Q-3), a decisão está na
tabela "Decisões" e a spec foi ajustada a ela.

| # | Pergunta | Recomendação desta spec | Por que importa |
|---|---|---|---|
| **Q-1** | A coluna usa **FK simples** (`references conversations(id)`) com o trigger garantindo a mesma organização, ou **FK composta**, que exige criar `unique (id, organization_id)` em `conversations`? | **FK simples + trigger.** Há onze FKs simples para `conversations` (precedente), e o índice único novo ficaria numa tabela quente só para uma garantia que o trigger já dá. Reavaliar se a T4b criar o índice por outro motivo | Decide se a migration cria um índice único em `conversations` |
| **Q-2** | `on delete` da FK: **`set null`**, `cascade` ou `no action`? | **`set null`.** Aqui o `null` é o lado **seguro** (vira `manager`+). `cascade` apagaria a história do lead (anti-pattern nº 7); `no action` bloquearia apagar conversa, que a #99 já fechou para a API mas o `service_role` ainda faz | Contrasta com `conversations.department_id` (T4a), onde o `null` abre a visibilidade e por isso a escolha foi `no action` |
| **Q-3** | A lista conversacional são os **sete** tipos que o dono nomeou, ou entram `send_vetoed`, `promise_unowned`, `next_action_*` e/ou `note`? | **Os sete**, e a **T0 mede** o `payload` dos outros. Se algum carregar texto de conversa, **volta ao dono** (a decisão F6 diz que tabela com texto de conversa entra sem nova decisão, mas **tipo** não foi dito) | Quem não está na lista continua sob a regra de lead de hoje |
| **Q-4** | **Pergunta 5 da #67** (ainda sem resposta): a atividade conversacional exige a visibilidade do lead **E** da conversa (adotada, a confirmar) ou só a da conversa? | **Não bloqueia esta spec**: a T3.3 só grava, e a coluna é a mesma nas duas respostas. Só muda a policy da T4b | Evita que esta spec fique esperando uma resposta que ela não usa |
| **Q-5** | Atividade conversacional **sem origem identificável** fica `null` e só `manager`+ a vê. Aceita que o **histórico** de `ai_turn` (cujo job pode ter sido expurgado) vire `manager`+ para a maioria, sem medir a proporção antes? | **Sim**, é o que a decisão F6-2 já escolheu; a proporção real é medida pela T3.2 (iv) numa instalação real e **não** bloqueia esta spec | Se a proporção for alta, um atendente deixa de ver o histórico de turnos da IA no lead. Falha fechada, mas perceptível |
| **Q-6** | O gate de "emissor não esquece a conversa" é **o compilador (união discriminada) + aviso em tempo de execução**, ou também um **`CHECK`/trigger** que recuse a linha sem conversa? | **Compilador + aviso.** `CHECK` quebra o `update.sh` do clone com atividade legada, e a coluna `type` é de vocabulário aberto (`CLAUDE.md`). Trigger que preenche sozinho esconderia o esquecimento | Decide se o banco ou o código vigia o emissor novo |
| **Q-7** | **Um PR ou dois** (banco primeiro, depois código)? | **Dois.** O `update.sh` aplica o banco antes da imagem, e o banco novo convive com a imagem antiga (coluna nulável). Um rollback de imagem não mexe no banco | Reduz o raio de um problema de migration e de um de emissor |

## Decisões
Cada resposta entra aqui, com o link de onde veio. **Fonte de todas:** comentário do Sciuba no #158,
https://github.com/itConesul/CRMPI/pull/158#issuecomment-7282705379 (2026-11-30, 15:15Z), relatando as decisões do dono.

| Data | Pergunta | Decisão | Efeito no design | Confirmado por |
|---|---|---|---|---|
| 2026-11-30 | **Q-1** FK | **FK composta** `(conversation_id, organization_id)`. **Contra** a recomendação da spec | `unique (id, organization_id)` em `conversations`; saem a mudança em `fn_validate_activity_lead_org`, o gatilho em `UPDATE OF`, o `security definer`, o `revoke` e o R-8. RNF-1 e CA-8 voltam a "nenhum grant muda" (§2.1, §2.3) | Sciuba (relato do dono) |
| 2026-11-30 | **Q-2** `on delete` | **`set null`**, na forma `on delete set null (conversation_id)` (pg15) | Só a forma: sem a lista de colunas o `set null` atingiria `organization_id`, que é `not null` (§2.1, CA-6) | Sciuba |
| 2026-11-30 | **Q-3** tipos | **Os sete mais `followup_scheduled`**. **Contra** a recomendação da spec ("os sete") | Oito tipos, **seis** emissores (`schedule-followup.ts:172`). `next_action_approved`/`dismissed` e **`followup_cancelled`** ficam **fora, como pendência conhecida**. **`followup_scheduled` tem dois caminhos** (decisão do dono, 15:25Z): o da IA grava a conversa e segue a regra da conversa; o do CRM não tem conversa e **segue a regra do lead**, separados por `source_id` (RF-10, CA-9; §2.2, §2.4, §2.5, R-7, R-9) | Sciuba |
| 2026-11-30 | **Q-4** Pergunta 5 | A atividade conversacional exige a visibilidade do **lead E da conversa** | Nada nesta spec (é a T4b); só o texto "ainda sem resposta" foi corrigido | Sciuba |
| 2026-11-30 | **Q-5** proporção sem origem | **Seguir sem medir agora, e medir antes de ligar a regra de setor** | Condição registrada em R-4 (§7). A proporção continua **não medida** | Sciuba |
| 2026-11-30 | **Q-6** gate do emissor | Compilador + aviso em execução | Nenhum | Sciuba |
| 2026-11-30 | **Q-7** um PR ou dois | **Dois**, banco primeiro | Nenhum (T2+T3, depois T4+T5+T6) | Sciuba |

## Comentários de review

| Data | Quem | Ponto | Como foi atendido |
|---|---|---|---|
| 2026-11-30 | Sciuba (review de `03e300e`, #158) | §2.3: o gatilho sem `security definer` recusa a atividade de quem acabou de transferir e já não vê a conversa; perde-se a linha | Função passa a `security definer` com `revoke execute ... from public, anon, authenticated` (02-design §2.3, RNF-1, CA-8). **Medido pelo revisor** (insert recusado com a coluna, passa com `definer`); o `revoke` **não foi testado** por ele nem por mim: é a T1. **Superado pela Q-1 (FK composta); ver o comentário de 15:15Z abaixo** |
| 2026-11-30 | Sciuba | CA-5 sem o caso de quem não vê a conversa | CA-5 ganha o caso como `authenticated` com sessão real, para a transferência e para o `release`, e a sabotagem "tirar o `security definer`" (03-testes). Cliente falso ou sem sessão não pega isso. **O caso permanece, como regressão; a sabotagem do `definer` saiu** |
| 2026-11-30 | Sciuba | A próxima migration é a `0245`; reconferir as linhas do `baseline.sql` | `0245` em 02-design, 04-tarefas e na tabela da T3.3. Linhas citadas **reconferidas**: o diff da `develop` desde `03e300e` só acrescenta ao fim do baseline (a partir da 23998) |
| 2026-11-30 | (autor) | Efeito colateral do `definer`: a consulta ao lead também deixa de passar pela RLS | R-8 em 02-design; o caso entra na T1 e o resultado é **registrado**. Não medido. **Superado em seguida pela Q-1: R-8 removido** |
| 2026-11-30 | Sciuba (comentário de 15:15Z, sobre `7fa81ab`) | Com a Q-1 (FK composta), o `security definer` e o `revoke` deixam de ser necessários; **o pedido original foi dele e não considerou essa alternativa**. Q-3 acrescenta `followup_scheduled` | **Atendido**: §2.1 e §2.3 reescritos, `definer`, `revoke`, gatilho, R-8 e a sabotagem do `definer` removidos, RNF-1 e CA-8 revertidos; oito tipos e seis emissores em toda a spec; Q-5 em R-4. CA-5 com sessão real **mantido como regressão**. Ver "Decisões" |
| 2026-11-30 | (autor) | `lib/followup/retorno-crm.ts:392` também grava `followup_scheduled`, por outro caminho (`registraAtividade`) | **Não estava na decisão.** Registrado em §2.5 e R-9; a T0 conferia e a spec voltava ao revisor. **Resolvido pelo review de 15:25Z abaixo** |
| 2026-11-30 | Sciuba (review de `7fa81ab`, 15:25Z, #158) | Falta: trocar gatilho + `definer` pela FK composta; incluir `followup_scheduled`; atualizar a linha da T3.3 do épico; registrar Q-1 a Q-7. **Ressalva:** `followup_scheduled` tem **dois** emissores, e o dono decidiu: o retorno da IA grava a conversa e segue a regra da conversa; o do CRM, sem conversa, **segue a regra do lead** | Itens 1, 2 (em parte) e 4 atendidos em `0dd7b70`. A ressalva e o item 3 estão na linha abaixo |
| 2026-11-30 | Sciuba (releitura de `0dd7b70`, 17:09Z, #158) | **Atendido:** FK composta, `followup_scheduled` no vocabulário, backfill e emissores, Q-1 a Q-7. **Falta:** (1) a ressalva: §2.5 e R-9 diziam que a spec não decide sobre `retorno-crm.ts`; a T4b não decide só pelo `type` (o `source_id` separa: nulo na IA, id do lead no CRM, com teste); RF-7 e CA-4 não valem para o tipo no caminho do CRM; `followup_cancelled` é pendência. (2) a linha da T3.3 em `67-expediente-e-setor/04-tarefas.md` ainda dizia "FK simples + trigger" | **Atendido**: **RF-10 e CA-9 novos**; §2.2 (união só dos **sete** via `AtividadeQueExigeConversa`; `followup_scheduled` fora do gate e coberto por teste próprio), §2.4 (as duas populações do histórico, separadas por `source_id`, como contrato da T4b), §2.5 (`retorno-crm.ts` **fora**, sem mudança), §3 (contratos), R-7, R-9; RF-7 e CA-4 restritos aos sete; `followup_cancelled` como pendência. A linha da T3.3 do épico agora diz **FK composta**, sem gatilho, oito tipos e seis emissores. Conferi no código: `schedule-followup.ts:179` `sourceId: null`; `retorno-crm.ts:307` `sourceId: input.alvo.leadId` (**lido, não executado**) |

## Medições de pré-implementação
- **O revisor mediu** (comentário de 15:15Z), num `pg15` descartável com a FK composta: a linha da transferência grava como
  `authenticated` que não vê a conversa; conversa de outra organização é recusada; apagar a conversa deixa a atividade com
  `conversation_id` nulo e a organização intacta. **Não mediu**: o tempo do índice em volume e o modo update. Por leitura, ele
  classificou `followup_scheduled`, `send_vetoed`, `promise_unowned`, `next_action_*` e `note`; **os demais tipos ninguém olhou**.
- **T0, feita no PR do banco (medida em `23bcbb8`, 2026-11-30; leitura de código e consultas só de leitura).**
  - **Tipos que ninguém leu, o que gravam** (emissores de produção): `lead_cooled`/`lead_reactivated` (`risk-worker.ts`),
    `reactivation_accepted`/`_dismissed` (`leads/[id]/reactivation/route.ts`), `reactivation_expired` (`reactivation.ts`) e
    `followup_paused`/`_resumed`/`_snoozed`/`_step_skipped` (`followup/intervencao.ts`) gravam **rótulo fixo e ids**
    (`enrollment_id`, `proposta_id`, datas). `consent_declined` (`webhooks/in`) grava a resposta do **formulário** (`raw_answer`) e
    `lead_disqualified`/`lead_needs_review` o **motivo da triagem inicial**: dado de formulário, **não conversa de WhatsApp**.
    `agent_move_corrected` grava rótulo fixo e etapas. **Nenhum carrega texto de conversa. A lista dos oito não cresce.**
  - **Achado, para o dono decidir (não entra sozinho):** `lead_created` (`lib/leads/nascimento-do-lead.ts:242`) grava
    `source_id = conversationId`, `source_module = "canal.ingest"` e `payload.conversation_id`, com `reason` fixo
    ("primeira mensagem recebida no WhatsApp"). Ele **aponta uma conversa, sem texto dela**. A Q-3 fixou os oito tipos; ele fica
    **fora**, e entrar seria um nono tipo (e o backfill dele, pela origem 1, já funcionaria).
  - **`followup_cancelled` (pendência conhecida): agora se sabe quem escreve.** Dois escritores, ambos por `cancelaRetornoNoCrm`:
    a rota `ai/followups/promises/[id]/cancel` (uma **pessoa**) e a ferramenta MCP de retenção (`lib/mcp/tools/retencao.ts:271`,
    o **modelo**). O `reason` é o texto livre do `motivo`. Segue **fora** dos oito e como pendência.
  - **NÃO LIDOS:** `stage_changed`, `appointment_*`, `demand_closed`, e o `payload` de `lead_edited`. Não são conversacionais pelo
    emissor (CRM e agenda), mas esta T0 **não** leu o que cada um grava.
  - **Chamador de `schedule-followup`:** `inbound-turn.ts:3029`, dentro de `executarTurnoDoAgente` (começa em `:1506`), onde
    `input.conversationId` **está no escopo**, o mesmo do `ai_turn`. O sexto emissor consegue gravar a conversa (PR do código).
  - **`registraFalhaDeAtividade`: nenhum dos emissores o chama** (0 ocorrências nos 8 arquivos: os 6 emissores, `activity-emitter.ts`
    e `agent-activity.ts`). O R-2 se confirma, e a T6 (PR do código) liga o helper onde faltar.
  - **Contagem por situação de origem, dos oito tipos** (consulta da T3.2 (iv) com `followup_scheduled` acrescentado;
    `begin read only` + `rollback`; **ambiente de desenvolvimento, nunca proporção de produção**): no banco de dev, 12 atividades
    no total, **6 conversacionais, todas com origem** (`conversation_claimed` 2, `handoff_resolved` 2, `handoff_triggered` 1) e
    `followup_scheduled` 1 sem origem (com `source_id`, ou seja, do caminho do CRM). **Zero `ai_turn`**, então as situações do
    `ai_turn` do CA-1 são sintéticas. No `deskcomm-fresh`: 1 atividade, `handoff_triggered` com origem.

## O que este PR do banco mediu e provou (T1 a T3)
- **Vermelho antes do código:** o invariante `atividade-diz-a-conversa` foi commitado **antes** da migration e reprovou 28 de 29 casos,
  todos pelo único motivo esperado (o apêndice da 0245 não existia); a semente passou, então os cenários são válidos.
- **Verde com o baseline em install e update**, ambos com `ON_ERROR_STOP=1`: 29 testes.
- **8 sabotagens, todas pegas** (cada uma aplicada só ao apêndice do `baseline.sql`): (1) sem o `case when <regex>` antes do cast, 27 reprovam;
  (2) sem a conferência de organização no 1º `UPDATE`, 27 reprovam (a FK recusa e o backfill inteiro cai); (3) o 3º `UPDATE` vira
  "a conversa mais recente da organização", reprovam exatamente os 2 casos do `ai_turn`; (4) sem `where conversation_id is null`,
  reprova a linha já preenchida; (5) FK **simples** no lugar da composta, reprovam os 3 casos de organização; (6) o **gatilho** do
  `#158` no lugar da FK, reprovam os 2 casos de regressão da transferência (é o defeito que o revisor mediu, e o teste reprova por ele);
  (7) `set null` sem a lista de colunas e (8) `cascade`, reprovam o do `delete from conversations`. **A primeira rodada das
  sabotagens 7 e 8 passou por defeito do meu script** (trocou a ocorrência num comentário, não no SQL); foi corrigida e refeita.
- **Tipos:** `lib/database.types.ts` ganha 10 linhas (3 colunas e a relação composta). A saída do CLI fixado (2.122.0, contra um `pg15`
  com o baseline) foi usada como **referência**, mas regenerar o arquivo inteiro gera **17.850 linhas de diferença** só de formatação e
  ordem (o arquivo do repo não segue a saída desse CLI), então só os trechos da tabela foram transplantados, no estilo do arquivo.

## Desvios da spec (cada um escolhido, nenhum silencioso)
1. **A FK entra `NOT VALID` e é validada em seguida, em comandos separados** (o padrão da T4a), e não num bloco único. A spec previa um
   bloco `do` só; o `add constraint` comum varre a tabela segurando um lock que bloqueia escrita em `conversations`, que tem escrita a
   cada mensagem. A coluna nasce toda nula, então não há dado a reprovar. O ganho vale quando cada comando é uma transação própria
   (`psql -f`, o caso do `install.sh`/`update.sh`); num runner que envolva tudo em uma transação, não é "sem bloqueio" (**não medido**).
2. **O apêndice está no fim do `baseline.sql`, depois do bloco da varredura de `anon`**, como as migrations 0241 a 0244, e não acima dela
   (`02-design.md` §2.6 dizia acima). A varredura só importa para **função** criada depois dela, e a 0245 não cria nenhuma; o teste
   `varredura-anon-e-o-ultimo-bloco` segue verde.
3. **O CA-7 (lista do SQL igual a `ATIVIDADES_DE_CONVERSA`)** não está neste PR: a constante nasce na T4, no PR do código. O backfill já usa
   os oito tipos no SQL.
4. **O CA-8 aparece como teste**, além da revisão do diff: o invariante afirma que o bloco não contém função, gatilho, policy, grant,
   `security definer` nem `CHECK`.

## O que NÃO está provado
- **O custo, em volume, do índice único novo em `conversations`**, do índice parcial e do backfill. Nada foi medido além de um banco
  de dev com 12 atividades; o **modo update com a tabela grande** também não.
- **O comportamento do lock** do `NOT VALID` + `VALIDATE` numa instalação com tráfego.
- **A proporção real de atividades conversacionais sem origem** (T3.2 (iv)): exige instalação real.
- **Que os seis emissores gravem a conversa**: é o PR do código (T4 a T6).

## O que o PR do código (#180) mediu e provou (T4 a T8; mergeado em 2026-12-01)
- **Vermelho antes do código:** 20 casos, todos pela coluna ou pela constante ausentes.
- **O compilador apontou os emissores** assim que a união entrou, mais três chamadores genéricos que passavam `ActivityType`
  solto (`intervencao`, `retorno-crm`, `risk-worker`), estreitados sem mudar comportamento. Os commits entre a T4 e o último
  emissor **não passam no typecheck sozinhos**; o conjunto passa.
- **Banco real** (`tests/invariants/emissores-gravam-a-conversa.test.ts`, 3 casos): o insert do motor grava a conversa; o retorno
  da IA sai com `source_id` nulo; a linha recusada pela FK vira `crm.activity_write_failed` pelo `emit_event` de verdade.
- **Sabotagens, todas pegas:** CRM sem `source_id`; IA com `source_id`; turno, chamador e emissor do retorno sem a conversa; tipo
  a mais no SQL do backfill; aviso desligado; união afrouxada (o `tsc` acusa o `@ts-expect-error`); motor sem o aviso de falha;
  insert sem a conversa.

### Desvios no PR do código
1. **`ids.conversationId` é opcional em `applyScheduleFollowup`.** O invariante congelado `retorno-anti-morte` a chama sem
   conversa. Quem cobra o motor é `tests/unit/atividades-de-conversa.test.ts` (AST).
2. **O `ai_turn` não tem teste de unidade que o execute** (está no meio de `executarTurnoDoAgente`): o compilador exige o campo
   e a AST confere que o valor é `input.conversationId`.
3. **A T6 no motor não chama `registraFalhaDeAtividade`**, que exige o client do Supabase: `agent-activity.ts` emite o mesmo
   evento por `pg.Pool`. Fica no funil, então vale também para os tipos não conversacionais que passam por ele.
4. **O CA-7 mora em `tests/unit/`** (lê o `baseline.sql`, não precisa de banco, e o invariante existente é congelado).

### Pendência trazida do review do PR do banco (#170), para antes da T4b
A união do nono dígito (bloco da 0198) não reaponta `crm_lead_activities.conversation_id`: apagar a conversa perdedora anula a
coluna. **Não está neste PR.** **Resolvida em 2026-12-04** (PR `fix/67-nono-digito-reaponta-conversa`): reproduzida num Postgres pg15 real (as colunas viravam NULL, com 0 erros na reaplicação do baseline) e corrigida no bloco da 0198 do `baseline.sql`, com teste em `tests/invariants/nono-digito-reaponta-conversa.test.ts`. **A mesma perda atingia `agent_inbox_items.conversation_id` (T3.3b), que esta pendência não citava.**

## Aprovação
- [x] **Spec aprovada por:** Sciuba, em 2026-11-30 ([review `APPROVED` do PR #158](https://github.com/itConesul/CRMPI/pull/158#pullrequestreview-6117653724), sobre `5942a2e`) — implementação liberada, em PR novo para a `develop`, seguindo `04-tarefas.md`
- [x] **Q-1 a Q-7** respondidas e registradas acima (2026-11-30, pelo comentário do Sciuba)
