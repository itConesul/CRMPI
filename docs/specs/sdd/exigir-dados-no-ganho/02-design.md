# 02 — Design

## 1. O que existe (medido em `5bb85de7d`)

1. **Ganhar é efeito de mover para etapa `is_won`, não uma ação.** `fn_crm_lead_close_on_stage` (`supabase/baseline.sql`) é um
   trigger que, ao ver `stage_id` numa etapa `is_won`, grava `status='won'` e `closed_at`. `lib/leads/encerramento.ts` (`encerraDemanda`) é
   o caminho de `POST /leads/{id}/win` e da IA, e só move a etapa. Quem muda `stage_id` por outro caminho ganha o negócio do mesmo jeito.
2. **O raio de escritores é grande.** `grep 'from("crm_leads")'` acha ~40 arquivos que escrevem: `app/api/v1/leads/_handler.ts`, `leads/[id]/move`,
   `leads/bulk`, `leads/import`, `pipelines/[id]/board`, `webhooks/in/[token]`, `lib/automation/engine.ts`, `lib/leads/{agent-stage-sync,
   handoff-stage-move,appointment-stage-move,stage-operations}.ts`, `lib/ai/runtime/tools.ts`, `lib/mcp/tools/{leads,handoff,retencao}.ts`,
   `lib/followup/*`, workers e funções SQL (`fn_demanda_encerrar`, atualizações em `baseline.sql`). Há também `INSERT` direto em etapa de ganho
   (importação, criação com `stage_id`).
2b. **Escrita direta de `status='won'` (medido).** O trigger de fechamento é `trg_crm_lead_close_on_stage` e dispara em
   `BEFORE INSERT OR UPDATE OF stage_id` (`baseline.sql`, trigger `trg_crm_lead_close_on_stage`): **não dispara em atualização de `status`**. Nenhum código de aplicação grava
   `crm_leads.status` (grep em `app/`, `lib/` e `workers/`: zero escritas; nenhum schema de `PATCH` de lead aceita `status`; a coluna só muda pelo
   trigger). Mas o banco **aceita** `update crm_leads set status='won', closed_at=now()` de quem tem escrita (a única barreira é o CHECK
   `crm_leads_closed_at_consistency`, que exige `closed_at` junto): o negócio fica ganho **sem mudar de etapa**. O portão tem de cobrir essa porta
   (§2.1), mesmo sem escritor hoje: o que não tem escritor hoje é exatamente o que o SQL de amanhã faz sem querer.
3. **A RLS deixa `agent`+ escrever em `crm_leads` pela REST**, com o JWT do usuário. Logo uma regra só em TypeScript **não é fechável** por
   "chamar em todo caminho": o caminho que não passa pelo nosso servidor escapa.
4. **`CustomFieldDef`** (`lib/schemas/settings.ts` l.130–158): `key,label,type,required,options`. Não tem `required_on_won`, `placeholder` nem
   `help`. Os campos do funil vêm de `pipeline.settings.fields` via `lib/leads/campos-do-funil.ts`; os valores vivem em `crm_leads.custom_fields`
   (`jsonb`). NÃO VERIFICADO (NV-1): se `required` é cobrado em algum lugar além da tela.
5. **O negócio já tem `value_cents` (bigint)** e `owner_user_id`; **não tem `company_id`** — a empresa chega por `contacts.company_id` (spec 171,
   vínculo 1:1). O brief pede "Valor total" como campo `number` do funil: **duplica** `value_cents` (DIRC). Ver Q4.
6. **A tabela de empresas** (`crm_companies`, migrations 0247/0248, **no `baseline.sql`** — `create table if not exists public.crm_companies`, conferido na revisão do #290; NV-2 resolvido) tem `cnpj`, `email`, `postal_code, street, street_number, address_complement, district, city, state` e inscrições. **Não há "e-mail de cobrança"
   separado**: só `email`. Ver Q5.
7. **Contatos** têm `email`, `cpf_encrypted`/`cpf_hash`, endereço (0248). Com o P2 (#266) o CPF é cifrado no servidor (`lib/contacts/cpf.ts`);
   "tem CPF" = `cpf_encrypted is not null`, sem decifrar.
8. **O P4 da spec 264 (N:N de empresas) e o P3 (telefones extras) NÃO existem** na develop: `contact_companies` e `contact_phones` têm zero
   ocorrências em `baseline.sql`. Esta spec **não depende** deles; se o P4 entrar, "pagador" precisa decidir qual das N empresas paga (Q6).
9. **Central:** `agent_inbox_items`, com `kind` num CHECK definido **uma vez** no baseline (teste `baseline-constraint-reconstruida`) e políticas
   restritivas por tipo. Tipo novo = migration + apêndice + 4 lugares de TypeScript (repository, copy, destino, dicionário). Mesmo molde do
   `access_removed_with_cards` da spec 263.
10. **Configuração de organização:** `organizations.settings` (jsonb) já guarda `security.mfa_required` e `department_isolation`/`unit_access` com guarda
    em `fn_guard_*`. A tela é `app/app/settings/tenant`. Existe `app/app/settings/billing` (tela de assinatura da instalação) e o nome "billing" já designa **aquilo**:
    por isso a chave e o catálogo desta spec vivem em **`settings.faturamento.*`** (revisão do #290, ajuste 3), nunca em `settings.billing.*`.
    Medido em `5bb85de7d`: nenhum código em `app/`, `lib/` ou `components/` lê `organizations.settings.billing` (NV-3 resolvido).

## 2. Desenho

### 2.1 A regra: uma função pura + um portão no banco (Q1)
`lib/crm/validar-ganho.ts` — `validarGanho({ lead, campos, pagador, config, hoje }) → Falta[]`. Pura, sem I/O, testada a seco. Cada `Falta` é
`{ codigo, campo, onde, mensagem }`, **sem nenhum valor sensível** (só o nome do campo e onde corrigir: `lead.campo:<key>`, `contato`, `empresa`).

O que a função não alcança é quem escreve `stage_id` sem passar por ela (§1.3). Três desenhos, **recomendo o C**:
- **A. Só TypeScript.** Cada um dos ~40 escritores chama a função; um teste de varredura reprova escritor novo. Barato, mas a REST direta e
  qualquer SQL novo escapam. Não cumpre "nenhum caminho escapa".
- **B. Regra duplicada em SQL.** Trigger que recusa a transição conferindo campos e pagador em plpgsql. Fecha tudo, mas duplica a regra
  (parcelas, pagador, CPF) em duas linguagens: viola DIRC e diverge com o tempo.
- **C. Selo de verificação (decidido, Q1).** A regra mora **só** na função TypeScript. O banco só garante que ninguém ganha **sem ter passado por ela**,
  **e que nada mudou desde que passou**.
  - **As três portas.** Um trigger `BEFORE INSERT OR UPDATE OF stage_id, status` em `crm_leads` (nome que ordena **depois** de
    `trg_crm_lead_close_on_stage`, mas sem depender da ordem: confere as duas condições por si) recusa, com a chave da organização ligada, toda **transição
    para ganho**: (a) `stage_id` passa a uma etapa `is_won`; (b) `status` passa a `'won'` **sem** mudar a etapa (§1, 2b); (c) o **`INSERT`** já nasce em
    etapa de ganho ou com `status='won'` (importação, criação; **recusa sempre**, ver abaixo). **Quando exige selo (regra exata, revisão do #290):** só na **entrada em ganho** — `new.status = 'won'` com `old.status <> 'won'` (ou `INSERT`),
    **ou** a etapa nova é `is_won` e a antiga não era. **Não exigem selo:** reabrir (`won → open`), perder (`→ lost`), editar um negócio **já ganho**
    (inclusive trocá-lo para outra etapa de ganho ou mexer em valor e campos) e mudar `status` sem virar ganho. Por isso negócio já ganho não é
    revalidado (RF-14) e as saídas de ganho nunca ficam presas pelo portão.
  - **O selo.** `lead_won_checks (organization_id, lead_id, estado_hash, checked_at, checked_by)`, gravado por `fn_lead_won_selar(lead, estado_hash_esperado)`
    **sobre um negócio que já existe**, depois de a função pura devolver lista vazia. Vale ~60 s e é **consumido** pela transição (uso único).
    Nenhum papel de aplicação tem `INSERT`/`UPDATE` na tabela (sem política para `authenticated`; só as funções abaixo escrevem nela).
  - **Selo amarrado ao que foi validado, e calculado sobre `NEW` (revisão do #290: o ajuste 2 original e o ponto 2 da segunda revisão).** `estado_hash` é o SHA-256 de uma forma
    canônica de: `value_cents`, `custom_fields` inteiro do negócio, `contact_id` e o **estado do pagador** (se empresa: id e `cnpj`, `email`, `postal_code`, `street`,
    `street_number`, `district`, `city`, `state`; se contato: id, "tem CPF" (`cpf_encrypted is not null`), `email` e o mesmo endereço). **Uma só definição, em SQL:**
    `fn_ganho_estado_hash(p_lead crm_leads)`, que recebe a **LINHA** e não o id. ⚠️ Num trigger `BEFORE`, ler `crm_leads` pelo id devolve a linha **antiga**: um
    `UPDATE` que muda `stage_id` **e** `value_cents`, `custom_fields` ou `contact_id` passaria com um selo válido para o estado antigo. Por isso:
    - **a transição chama `fn_ganho_estado_hash(NEW)`** — as colunas do negócio saem de `NEW`; o pagador (outras tabelas) é lido por `NEW.contact_id`,
      e, sendo `security definer` com `search_path` fixo, o resultado **não depende da RLS de quem escreve** (senão o mesmo estado teria hashes diferentes por papel);
    - **o selo** guarda o hash do estado **no momento de selar** (a linha existente, lida por dentro de `fn_lead_won_selar`, que também recalcula e recusa
      `409 won_state_changed` se o servidor selou um hash que já não vale);
    - a transição compara `hash(NEW)` com o selo. Logo, **o `UPDATE` que ganha não pode mexer em nenhuma coluna coberta pelo hash**: só `stage_id`/`status`
      (e o que o hash ignora: `position_in_stage`, `updated_at`, `closed_at`), exatamente o que `encerraDemanda` faz hoje.
    Resultado: uma edição feita nos 60 s, **ou no próprio comando que ganha**, não passa com o selo antigo.
  - **Fluxo comum (`POST /win` sem `dados`).** O servidor **lê** o hash do negócio existente (`fn_ganho_estado_hash_atual(lead_id)`, `service_role`), valida a regra com
    os dados que leu, chama `fn_lead_won_selar(lead, hash_lido)` e então move a etapa; se o estado mudou entre a leitura e o selo, `409 won_state_changed`.
  - **A porta (c), `INSERT` já ganho (revisão do #290, ponto 1) — decidido: opção (a), "insere aberto, sela, move".** `fn_lead_won_selar` pressupõe a linha
    existente, e no `INSERT` ela ainda não existe; logo **não há selo possível para um `INSERT` já ganho**, e a porta (c) **recusa sempre** com a chave ligada
    (`won_seal_required`, mesmo se houver selo de outro negócio). Quem cria negócio já ganho (importação, criação com `stage_id` de ganho, webhook de entrada) faz, no
    servidor: (1) valida a regra com os valores **propostos** (a função pura aceita a sobreposição, §2.7) **antes** de gravar nada — com faltas, a linha **não é
    criada** e a recusa é por linha; (2) insere o negócio **aberto**, na primeira etapa aberta do funil; (3) lê o hash, sela e **move** para a etapa de ganho, que
    é a transição comum `open → won` das portas (a)/(b). Isso **não quebra o CA-2c**: o "aceita o mesmo com selo válido" passa a valer para as portas (a) e (b), e a
    (c) tem o seu teste próprio ("recusa sempre"). Por que não a opção (b), selo próprio do `INSERT`: exigiria um segundo desenho de selo (hash sobre `NEW` num
    `INSERT`, selo sem `lead_id`, outro prazo e outra chave de uso único) para cobrir um caso que a transição comum já cobre. **Custo declarado:** o negócio passa por
    uma etapa aberta por instantes; `lead.created` sai com a etapa aberta e `lead.won` em seguida, e a timeline mostra os dois passos. Se o servidor cair entre (2)
    e (3), sobra um negócio **aberto**, visível e completo, nunca um ganho sem selo. NV-7: conferir se algum gatilho de automação "entrou na etapa X" dispararia
    na etapa intermediária.
  - **Isto não é o desenho B.** O hash é um resumo dos **dados**, não a regra: o que é "falta" continua só no TypeScript. O custo é que a **lista de colunas do
    hash** (SQL) precisa cobrir tudo o que a regra lê (TypeScript). Divergência só pode ser **fail-closed no lado errado** se a regra passar a ler algo que o hash
    ignora (a edição passaria despercebida); por isso há um **invariante** que compara as colunas do pagador usadas por `lib/crm/pagador.ts`
    (`CAMPOS_DO_ENDERECO` etc.) com as do `fn_ganho_estado_hash` e reprova se a regra ler coluna que o hash não cobre (`03-testes.md`, CA-2c).
  - **Custo e risco declarados:** o selo precisa vir do **servidor** (recalcular a regra em SQL seria o desenho B). Logo a função de selo é `service_role`-only e o
    servidor a chama com o admin client **filtrando `organization_id` de fonte confiável** (o lead lido sob RLS do usuário). O risco aceito: quem conseguir
    chamar a função de selo sem passar pela regra ganha o negócio; por isso ela não é alcançável pela REST (as duas revogações de `EXECUTE`) e há teste que prova isso.
  - Ver Q1: se o dono prefere A (mais simples) assumindo o buraco da REST direta, ou C.

### 2.2 Chave, semeadura e desligar
- `settings.faturamento.exigir_dados_no_ganho` (boolean, padrão ausente = `false`). Mudança só por `PATCH /api/v1/settings/faturamento` (nome a
  fixar), `admin`, audit `faturamento.changed` com antes/depois. Guarda de banco para o `update.sh` não quebrar org existente (precedente:
  `fn_guard_isolamento_sob_unidades`).
- **Semeadura ao ligar** (função `fn_semear_campos_de_faturamento(org)`, idempotente): para cada funil com etapa de ganho, acrescenta os 4 campos a
  `pipeline.settings.fields` **se a `key` ainda não existe**; se existe, **não toca** e devolve a colisão. A resposta do `PATCH` traz `colisoes[]` e a
  tela as mostra. Funil novo com etapa de ganho recebe os campos na criação se a chave estiver ligada (o `POST /pipelines` chama a mesma função).
- **Desligar** não remove campos (RF-7: nada é apagado) e a regra para de valer.
- Chaves dos campos: `faturamento_empresa` (a empresa **emissora** do grupo, Q2), `faturamento_servico`, `faturamento_parcelas`, `faturamento_descricao`; o valor total é `crm_leads.value_cents` (Q3) (fixas,
  prefixo `faturamento_`, para a colisão ser previsível).

### 2.3 Configuração da organização (RF-8, RF-9)
`settings.faturamento.catalogo = { empresas: [{ id, nome, formas: ["PIX","BOLETO"] }], servicos: [{ id, nome }] }`, editável em Configurações › Organização. Zod
central em `lib/schemas/settings.ts`. As `formas` aceitas por empresa moram aqui. Lista vazia de `empresas`/`servicos` com a chave ligada: o diálogo
avisa "peça ao administrador para cadastrar" (nunca bloqueia a org inteira sem explicar).

### 2.4 Pagador
`resolverPagador(lead)`: se `contacts.company_id` do contato do negócio existe → **empresa**; senão → **contato**. Faltas por tipo:
- empresa: `cnpj`, e-mail (Q5), endereço completo; contato: `cpf_encrypted`, `email`, endereço completo.
- "Endereço completo com CEP" = `postal_code`, `street`, `street_number`, `district`, `city`, `state` preenchidos; `address_complement` opcional.
O mapeamento fica numa constante única (`lib/crm/pagador.ts`), não repetida na tela.

### 2.5 Parcelas (RF-9)
Parse de `DD/MM/AAAA - valor - FORMA` por linha; valor em pt-BR (`1.500,00`), convertido para **centavos inteiros** (sem float). Faltas distintas:
`parcelas_malformada` (linha N), `parcelas_soma_diferente` (soma × total), `parcelas_vencimento_passado` (linha N), `parcelas_forma_nao_aceita` (linha N, empresa
X). "Passado" usa a data de hoje **no fuso da organização**. A soma é comparada ao `value_cents` do negócio, em centavos inteiros (Q3/Q4).

### 2.6 Recusa, auditoria e Central
- **Pessoa na tela / API com token de usuário:** `422 won_requirements_missing`, `details: { faltas: Falta[] }`.
- **Automação, agente, webhook de entrada, MCP sem pessoa:** o negócio **não** ganha; audita `lead.won_refused` (ator, origem, faltas, **sem valores
  sensíveis**); abre `agent_inbox_items` `won_requirements_missing` para `owner_user_id`; sem responsável, para os gerentes (política restritiva
  por tipo, como na spec 263). Item **idempotente por (lead, origem)** enquanto aberto: uma automação que tenta de novo a cada minuto não cria
  mil avisos; e fecha sozinho quando o negócio ganha ou a lista de faltas esvazia. A Central diz o que falta e linka o negócio.
- Hoje o caminho do webhook de entrada e da automação **engole** a recusa? NV-4: conferir `lib/automation/engine.ts` e `webhooks/in/[token]`.

### 2.7 O diálogo da tela (RF-13)
Ao receber `won_requirements_missing`, a tela abre o diálogo com as faltas agrupadas (Negócio · Pagador). Cada grupo é editável ali mesmo (CPF pelo
componente do P2, que cifra no servidor; endereço com busca de CEP se já existir no repo, NV-5). "Salvar e ganhar" chama **uma** rota
(`POST /leads/{id}/win` com `dados`), que valida **com os valores propostos** (a função pura aceita a sobreposição), grava pagador e campos e move a etapa
**numa transação** (RPC `fn_ganhar_com_dados`, desenho abaixo). Falha em qualquer passo desfaz tudo (CA-9).

**`fn_ganhar_com_dados` e o selo (revisão do #290, ponto 3; segunda rodada, travas de acesso e ordem do hash).** O desenho anterior (`security invoker`) não fechava: o selo
exige o hash do estado **já alterado**, que o servidor não consegue ler antes de a função gravar, e `fn_lead_won_selar` é só de `service_role`. Redesenho: a função
é **`security definer`** (`execute` só para `service_role`, as **duas** revogações do CLAUDE.md §9). ⚠️ Por ser `definer`, **a RLS não vale dentro dela**: sem travas
próprias, um atendente poderia ganhar e alterar um negócio de funil a que não tem acesso. Por isso há **duas travas**, uma em cada camada, e a sequência abaixo.

**Rota `POST /leads/{id}/win` com `dados`, na ordem:**
1. `requireRole("agent")` sobre a **sessão** (`getUser()`): `p_org = authz.org.orgId` e `p_actor = authz.user.id`. **Nunca** do body nem da URL; o body só diz *qual* negócio e *quais* dados.
2. **Trava (a), na rota, com o cliente de SESSÃO (RLS valendo):** lê o negócio e o pagador (contato/empresa). Negócio que não aparece → `404` (não revela se existe em
   outra organização ou em funil sem acesso). Confere que a pessoa **pode editar o pagador** (contato: `fn_can_view_contact` da política `tenant_isolation_contacts_update`; empresa: papel ≥ `agent` da política `crm_companies_update`; NV-6 resolvido no 5º passo abaixo): sem permissão → `403`.
   Nada é gravado até aqui.
3. **Pede o hash do estado proposto ANTES de ler os dados para validar**, como no fluxo sem `dados`: `fn_ganho_estado_hash_proposto(lead, dados)` (`service_role`, só leitura:
   aplica a sobreposição em memória à linha e ao pagador). Esse é o `p_hash_validado`.
4. **Só então lê os dados atuais** (cliente de sessão), aplica a sobreposição e roda `validarGanho`. Faltas → `422 won_requirements_missing`. Sem faltas, chama a função.
   *Por que nesta ordem:* se o hash fosse pedido **depois** de ler os dados, uma edição feita entre a leitura e o hash entraria no hash e a validação (feita sobre os dados
   antigos) valeria para um estado que ninguém validou. Com o hash **antes**, a edição no intervalo faz o estado que a função grava (estado atual + sobreposição) ter
   hash diferente de `p_hash_validado`, e a função recusa com `won_state_changed`.

**Dentro de `fn_ganhar_com_dados(p_org, p_lead, p_actor, p_dados jsonb, p_hash_validado text)`, numa só transação:**
- **1º, identidade (antes de qualquer `set_config`).** O negócio pertence a `p_org` (`crm_leads.organization_id = p_org`, senão `not_found`) e `p_actor` é membro de `p_org`
  (vínculo ativo, `revoked_at is null`) com papel ≥ `agent`. Elas não substituem o `requireRole` da rota: `p_org` e `p_actor` são **parâmetros** e só valem porque a rota os resolveu da sessão.
- **2º, só DEPOIS da identidade confirmada: fixar o ator.** ⚠️ **Como `auth.uid()` resolve o usuário** (lido, não suposto: `auth.uid()` não está no `baseline.sql` — vem do Supabase —, e o
  o `scripts/test-db.sh` traz a **cópia fiel** dele, na função `auth.uid()` do seu preâmbulo, conferida em 2026-08-11 contra `supabase/postgres:17.6.1.106`; ⚠️ o piso suportado é **pg15**, por isso o §03-testes exige também um caso pela rota real num Supabase local): `coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid` — **os dois, nesta ordem**: `claim.sub` vence; `claims->>'sub'` só vale se o primeiro for vazio.
  Logo `set_config('request.jwt.claim.sub', p_actor::text, true)` **sempre prevalece**, venha o JWT da `service_role` com `claims` ou sem. Regras, sem exceção:
  - **nunca antes** da conferência de identidade (um `p_actor` não confirmado jamais chega a ser o `auth.uid()` de nada);
  - **sempre `is_local = true`**: o valor morre com a transação (um `false` o deixaria na conexão do pool e o próximo comando herdaria o ator);
  - só `claim.sub` é fixado: `request.jwt.claims` e o papel do banco (`service_role`) ficam como vieram.
- **3º, travar a linha, ANTES de avaliar qualquer acesso (3ª revisão do #290).** `select … from crm_leads where id = p_lead and organization_id = p_org for update`
  (ausente → `not_found`). ⚠️ O predicado de acesso **não** pode ser avaliado sobre o que a rota leu: entre a leitura da rota e esta chamada outro processo pode trocar o
  `owner_user_id` ou o `pipeline_id`, e a função autorizaria o ator sobre um dono/funil que já não é o da linha (corrida de checagem-e-uso). Com a linha **travada**, `owner_user_id` e
  `pipeline_id` lidos dela são os que valem até o fim da transação; quem estiver trocando dono ou funil espera o `commit` e a função enxerga o valor novo.
- **4º, só DEPOIS de travar: fixar o ator** (`set_config('request.jwt.claim.sub', p_actor::text, true)`, regras do 2º acima: só depois da identidade, sempre `is_local = true`).
  *Por que o `set_config` vem depois do `for update` e antes do predicado:* as peças do predicado leem `auth.uid()`; avaliadas sem o ator fixado elas veriam um ator nulo e recusariam todo mundo.
  O `for update` não lê `auth.uid()`, então pode e deve vir primeiro.
- **5º, Trava (b), segunda, no corpo, sobre a linha travada.** Com a linha travada e o ator fixado, a função avalia **exatamente o predicado da política `crm_leads_update`**
  (`using` e `with check` são idênticos), com `owner_user_id` e `pipeline_id` **da linha travada**, nunca de parâmetro: `fn_role_at_least(p_org,'agent') and fn_can_view_pipeline(p_org, pipeline_id)`
  `and (fn_role_at_least(p_org,'manager') or fn_can_view_lead(p_org, owner_user_id, pipeline_id))` (a de 3 argumentos, que compõe `fn_can_view_pipeline` e a de 2 argumentos `fn_can_view_lead`).
  Para o **contato pagador**, o predicado da política `tenant_isolation_contacts_update` (`using`): `fn_can_view_contact(p_org, contact_id)` e `organization_id = p_org`; o `with check` dessa política exige só
  pertencer à organização, de modo que o **papel mínimo vem da rota** (`requireRole("agent")`) e do papel conferido no 1º passo, não da política do contato (NV-6, resolvido).
  Para a **empresa pagadora**, o predicado da política `crm_companies_update`: **só** `fn_role_at_least(organization_id, 'agent')` (`using` e `with check` iguais), sem escopo por unidade nem
  por funil, e `crm_companies.organization_id = p_org` (a FK composta do contato já recusa empresa de outra organização, mas a função confere por conta própria porque é `definer`). A política
  restritiva `support_write_update` (`fn_support_write_allowed`) só vale para sessão de suporte e não se aplica a `p_actor`; fica registrada para o caso de a função um dia atender suporte.
  **Sem acesso em qualquer das três → recusa** (`not_found`, sem revelar). Usar os **mesmos** predicados e não uma cópia com o ator por parâmetro evita duas regras de acesso que divergem (DIRC).
- **NV-8 — o que muda com o ator fixado.** Até o fim da transação, `auth.uid()` devolve `p_actor`. **Isto é o comportamento desejado, não um efeito colateral:** os gatilhos que a
  transação dispara (atividade na timeline, `event_log`, auditoria de linha) passam a **atribuir a mudança ao `p_actor`** — a pessoa que clicou "Salvar e ganhar" — em vez de a um ator nulo.
  O que precisa de prova (invariante abaixo): que dentro da função `auth.uid() = p_actor` e que, depois de a transação acabar, o valor **não vaza** para a conexão seguinte.
- **6º, gravar** (a linha já está travada desde o 3º): grava pagador, campos e `value_cents` (CPF **já cifrado** pelo servidor); **recalcula** `fn_ganho_estado_hash` do estado que acabou de gravar e
  **compara com `p_hash_validado`** (diferente → `won_state_changed`, tudo desfeito); insere o selo internamente e faz o `UPDATE … stage_id`, que a transição consome.
**Por que isto não abre uma porta que pula o selo:** (i) a função **não desliga nem contorna** o trigger (nenhum `session_replication_role`, nenhuma bandeira de
exceção): o selo que ela cria é consumido pela **mesma** transição das outras portas; (ii) ela só grava **o que foi validado**: o hash do estado que ela escreveu tem de ser
igual ao hash que o servidor validou, então uma chamada não consegue gravar dado diferente do que a regra aprovou; (iii) não é alcançável pela REST nem pelo `anon`/`authenticated`
(teste do `hardening-definer-varredura` e invariante próprio); (iv) o risco residual é o mesmo já aceito em §2.1: quem tem a `service_role` e chama a função com um hash
que ele mesmo calculou ganha um negócio **sem passar pela regra em TypeScript**. O que a função **não** deixa é fazê-lo a partir de `authenticated`. Escolha entre as duas
opções do revisor: a "calcula o selo por dentro" foi adotada **junto** com o `definer` restrito, porque sozinha ela exigiria que a função repetisse a regra (desenho B).
Quem não tem permissão para editar o pagador vê a lista e "peça a <gerente>" (contato: alcance de `fn_can_view_contact`; empresa: papel ≥ `agent`; NV-6).

### 2.8 Webhook de saída (RF-15)
O evento `lead.won` ganha, quando a chave está ligada, o bloco `faturamento`: campos do negócio, `{lead_id, contact_id, company_id, owner_user_id}`,
`pagador: "empresa"|"contato"`, mais (revisão do #290, ajuste 4): **`event_id`** (a mesma identidade do evento em `event_log`, estável entre reenvios, para o
`agents_law` descartar repetição) e a **empresa emissora pelo `id` do catálogo** (`faturamento.empresa_emissora_id`), **nunca pelo nome** (o nome é editável e
muda; o id é a chave de integração). **Sem CPF/CNPJ.** Contrato em `docs/integrations/webhook-ganho-agents-law.md` (novo), que documenta a semântica de
`event_id` (entrega ao-menos-uma-vez, consumidor idempotente) e que `empresa_emissora_id` é o `id` do catálogo; teste que reprova qualquer 11 ou 14 dígitos no payload.

## 3. API / MCP
| Rota | Mudança |
|---|---|
| `POST /leads/{id}/win`, `PATCH /leads/{id}` (stage), `POST /leads/{id}/move`, `/leads/bulk`, `/pipelines/{id}/board`, `/leads/import`, `webhooks/in/{token}` | passam pela função e devolvem `won_requirements_missing`; `bulk` e `import` devolvem **por linha** |
| MCP `crm_win_lead`/`crm_move_lead` e a capacidade de encerramento da IA | idem; ferramenta recusada devolve a lista de faltas ao agente |
| `PATCH /settings/faturamento` (novo) | liga/desliga + semeadura, `admin` |
| `GET/PUT /settings/faturamento/catalogo` (novo) | empresas/serviços/formas, `admin` |

## 4. Telas
Configurações › Organização: interruptor, catálogo de empresas/serviços/formas, aviso de colisões. Editor de campo do funil: `required_on_won`, `placeholder`,
`help`. Quadro/ficha: o diálogo do §2.7. Central: texto do novo tipo, com destino no negócio.

## 5. Sistema Vivo (checklist)
1. **Não é ilha:** entrada = tentativa de ganho por qualquer origem; saída = ganho, recusa auditada, item na Central e evento `lead.won` com o bloco de faturamento.
2. **Continuidade IA↔humano:** a recusa à IA volta ao agente como lista de faltas e abre item para o humano (RF-12).
3. **Log visível:** `lead.won_refused` em audit **e** atividade na timeline do negócio (o que faltou), não só em `api_audit_log`.
4. **Nenhuma demanda sem próximo passo:** o item da Central é o próximo passo de quem foi barrado.
5. **Informação com propósito:** a lista de faltas diz campo e onde corrigir, nunca o valor.
6. **Configuração com superfície:** chave, catálogo e formas têm tela (§4).
7. **Todo laço se fecha:** o item fecha sozinho quando o negócio ganha; a medição de quantos ganhos foram barrados fica no audit.
Mapa vivo: peça nova `validar-ganho` com arestas para `encerramento`, `automation/engine`, `webhooks/in`, `mcp/tools/leads`, Central e `event_log`.

## 6. Schema (resumo; só após a aprovação)
`lead_won_checks` com `estado_hash` (Q1=C), `fn_ganho_estado_hash(crm_leads)` (sobre `NEW`), `fn_ganho_estado_hash_proposto`, `fn_lead_won_selar`, `fn_ganhar_com_dados` (`security definer`, só `service_role`), trigger de transição nas três portas (a porta do `INSERT` recusa sempre), tipo `won_requirements_missing` em `agent_inbox_items`, guarda da chave, função de
semeadura; tripla de migration; as **duas** revogações de `EXECUTE` nas funções novas; teste de isolamento entre organizações para `lead_won_checks`.
