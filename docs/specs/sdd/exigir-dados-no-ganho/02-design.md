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
5. **O negócio já tem `value_cents` (bigint)** e `owner_user_id`; **não tem `company_id`** (medido no SHA acima; a Frente 8 T1, migration 0268, acrescenta, e o pagador passa a usá-la, §2.4) — a empresa chega por `contacts.company_id` (spec 171,
   vínculo 1:1). O brief pede "Valor total" como campo `number` do funil: **duplica** `value_cents` (DIRC). Ver Q4.
6. **A tabela de empresas** (`crm_companies`, migrations 0247/0248, **no `baseline.sql`** — `create table if not exists public.crm_companies`, conferido na revisão do #290; NV-2 resolvido) tem `cnpj`, `email`, `postal_code, street, street_number, address_complement, district, city, state` e inscrições. **Não há "e-mail de cobrança"
   separado**: só `email`. Ver Q5.
7. **Contatos** têm `email`, `cpf_encrypted`/`cpf_hash`, endereço (0248). Com o P2 (#266) o CPF é cifrado no servidor (`lib/contacts/cpf.ts`);
   "tem CPF" = `cpf_encrypted is not null`, sem decifrar.
8. **O P4 da spec 264 (N:N de empresas) e o P3 (telefones extras) NÃO existem** na develop: `contact_companies` e `contact_phones` têm zero
   ocorrências em `baseline.sql`. Esta spec **não depende** deles; se o P4 entrar, "pagador" precisa decidir qual das N empresas paga (Q6). (Superado em 2026-12-13: o pagador é a empresa do **negócio**, §2.4.)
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
    **sobre um negócio que já existe**, depois de a função pura devolver lista vazia. Vale ~60 s e é **consumido** pela transição (uso único). O selo consumido **não é apagado**: guarda `consumido_em`, e é por ele que a busca do documento (§2.9) prova que o negócio ganho passou pelo portão.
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
- Chaves dos campos: `faturamento_empresa` (a empresa **emissora** do grupo, Q2; guarda o **id**), `faturamento_servico` (guarda o **id** do serviço, §2.3), `faturamento_parcelas`, `faturamento_descricao`; o valor total é `crm_leads.value_cents` (Q3) (fixas,
  prefixo `faturamento_`, para a colisão ser previsível).

### 2.3 Configuração da organização (RF-8, RF-9, RF-17, RF-18)
**Revisão 2 do dono (2026-12-09):** o catálogo é **por empresa**, e o serviço tem **id** (chave de integração).
```json
{ "settings": { "faturamento": { "catalogo": { "empresas": [
  { "id": "emp_montanes", "nome": "Montanes", "formas": ["BOLETO"],
    "servicos": [ { "id": "SRV00022", "nome": "Registro de marca" } ] },
  { "id": "emp_exemplo",  "nome": "Exemplo Serviços", "formas": ["PIX", "BOLETO"],
    "servicos": [ { "id": "SRV00031", "nome": "Consultoria mensal" } ] }
] } } } }
```
Editável em Configurações › Organização; Zod central em `lib/schemas/settings.ts`. Regras do catálogo (o Zod as impõe ao salvar):
- **`empresa.id`** e **`servico.id`** são **texto livre do admin, únicos em todo o catálogo da organização** (uma empresa não repete id de outra; um serviço não repete id de outro,
  nem entre empresas). **Por que único em todo o catálogo (Q11, confirmado pelo dono em 2026-12-09):** afrouxar depois para "único por empresa" é **seguro** (nenhum dado já gravado viola a regra mais frouxa); apertar depois, de "por empresa" para "global", exigiria **deduplicar dados de clientes** (ids repetidos entre empresas já gravados em `custom_fields` e já enviados ao consumidor). Na dúvida, começa-se pelo lado que só se solta. Na Cone Sul o `servico.id` é o **código do Omie** (ex.: `SRV00022`); nas demais organizações é o que o admin escolher. Decisão de desenho: um serviço **pertence a uma só empresa**
  (é o que permite a tela filtrar); a unicidade global evita que `empresa_emissora_id` + `servico_id` fiquem ambíguos para o consumidor.
- **O `id` é a chave de integração e não é editável depois de criado** (a tela só deixa renomear o `nome`; mudar o `id` é arquivar o serviço e criar outro). Renomear o `nome` **nunca** altera o que o webhook envia (CA-14).
- As **`formas`** aceitas continuam **por empresa** (RF-9). Lista vazia de `empresas` (ou empresa sem `servicos`) com a chave ligada: o diálogo avisa "peça ao administrador para cadastrar" (nunca bloqueia a org inteira sem explicar).
- **O campo `faturamento_servico` guarda o `id`**, não o nome. A tela do negócio mostra o `nome`, mas o valor gravado em `custom_fields.faturamento_servico` é o `id`. O `faturamento_empresa` já guarda o `id` da empresa (Q2).
- **A tela filtra os serviços pela empresa escolhida:** escolher a empresa restringe as opções do serviço àquela empresa; trocar a empresa **limpa** o serviço escolhido se ele não pertencer à nova. As opções do select vêm do catálogo em tempo de exibição (não de `options` estático do `CustomFieldDef`).
- **Regra no servidor** (`validar-ganho`, RF-18): serviço preenchido que **não existe nos serviços da empresa escolhida** gera a falta **`servico_fora_da_empresa`** (campo `faturamento_servico`, onde: `negocio`), seja porque pertence a outra empresa, porque foi arquivado ou porque o id não existe. A tela filtrar não basta: a API, a IA e o webhook de entrada podem gravar o valor direto.
- A entrada de `validar-ganho` passa a receber o catálogo **aninhado** (`empresas[].servicos`); a lista plana `servicos` do desenho anterior sai.
- **Migration e backfill: nenhum dos dois (medido no G1b).** O formato plano **nunca foi gravado**: era só o tipo de entrada da função pura, e o G2 (que cria `settings.faturamento`, a tela e a semeadura) ainda não existe, então nenhuma organização tem catálogo, nem plano nem aninhado, e nenhum `faturamento_servico` foi gravado por nome. **Por isso não há conversor do plano**: ele seria inventado (a lista plana não diz a qual empresa cada serviço pertence, e atribuí-lo a todas violaria o id único). O catálogo nasce aninhado no G2. Um valor que não seja um id do catálogo (inclusive um nome) é recusado como `servico_fora_da_empresa`, de propósito.
- **Onde mora o quê (G1b):** o tipo e a conferência de ids repetidos em `lib/crm/catalogo-de-faturamento.ts` (`defeitosDoCatalogo`, pura); a falta em `lib/crm/faltas.ts` e a regra em `lib/crm/validar-ganho.ts`. O **G2** chama `defeitosDoCatalogo` ao salvar e recusa o salvamento enquanto houver defeito; a imutabilidade do `id` e o filtro da tela também são do G2.

### 2.4 Pagador
**Decisão do dono (2026-12-13, `05-revisao.md`, "Pagador = vínculo do negócio"):** o pagador **não tem vínculo próprio**. Ele nasce do que o
negócio já tem (Frente 8, `negocio-como-centro`) e pode ser trocado, **mexendo nesse mesmo vínculo**:

- `resolverPagador(lead)`: se `crm_leads.company_id` existe → **empresa**; senão → a **pessoa** (`crm_leads.contact_id`). Nada de ler
  `contacts.company_id` (a empresa da pessoa deixou de decidir; D3 da Frente 8: sem herança silenciosa).
- **Trocar o pagador** = escolher, entre a empresa e a pessoa do negócio, quem paga; a rota grava em `crm_leads.company_id` / `contact_id`, as
  mesmas colunas que a tela do negócio edita. **Não existe `payer_*`, nem tabela, nem campo em `custom_fields`**: um segundo vínculo
  paralelo envelheceria divergente do primeiro (anti-pattern 2).
- O `fn_ganho_estado_hash` (§2.2) passa a conter `crm_leads.company_id` e o estado do pagador **lido por ele**, e não mais o da empresa do contato.
- Depende da T1 da Frente 8 (coluna `crm_leads.company_id`). O código do G1 que lê `contacts.company_id` é trocado **no G3**, junto da tela.

Faltas por tipo:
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

### 2.8 Webhook de saída (RF-15) e contrato previsto
O consumidor é o **`agents_law` (Gringotts)**, que emite OS e boletos no Omie. **O caminho do `lead.won` (NV-9, fechado e conferido no código):** o trigger `fn_emit_event_on_lead_change` em `crm_leads` chama `fn_log_event(org, 'lead.won', {lead_id, value_cents})` → linha em `event_log` → `lib/automation/engine.ts` (`buildContext` hidrata `lead`, `contact`, `pipeline` e `stage`) → ação `call_webhook` (`lib/automation/actions/call-webhook.ts`). O evento `lead.won` ganha, quando a chave está ligada, o bloco `faturamento` dentro de `data`. O
envelope e os cabeçalhos são os que o webhook de saída já tem (`lib/automation/actions/call-webhook.ts`: corpo `{ event, occurred_at, data }`, cabeçalhos `X-Deskcomm-Event` e
`X-Deskcomm-Signature`, HMAC SHA-256 hex do corpo). O bloco novo leva:

| Campo | Conteúdo |
|---|---|
| `event_id` (em `data`, **novo no G6**) | o `id` da linha em `event_log` (`ctx.event.id`), **estável entre reenvios** (entrega ao-menos-uma-vez; o consumidor descarta repetição). O `occurred_at` do envelope **não** serve de chave: é o instante do envio (`new Date()` na ação) e muda a cada reexecução |
| `faturamento.lead_id`, `contact_id`, `company_id` (ou `null`), `owner_user_id` | ids |
| `faturamento.pagador` | `"empresa"` ou `"contato"` |
| `faturamento.empresa_emissora_id` | o `id` da empresa no catálogo, **nunca o nome** (o nome é editável) |
| `faturamento.servico_id` | o `id` do serviço no catálogo (na Cone Sul, o código do Omie), **nunca o nome** (rev. 2, RF-17) |
| `faturamento.valor_total_cents`, `currency` | `crm_leads.value_cents` e `"BRL"` |
| `faturamento.parcelas` | **estruturadas** (rev. 2, ajuste 4): `[{ vencimento: "AAAA-MM-DD", valor_cents: int, forma: "PIX"\|"BOLETO" }]`, já parseadas pelo servidor; a soma é igual a `valor_total_cents`. O texto digitado fica só na tela |
| `faturamento.descricao` | a "descrição do fechamento" |

**Sem CPF/CNPJ**: o documento do pagador **não** vai no webhook. Quem precisa dele (o `agents_law`, para emitir) o busca por `GET /api/v1/leads/{id}/faturamento` (§2.9), com token de escopo próprio e revelação auditada.
**O que o `data` de hoje leva, e o que o G6 muda (medido em `fe13dbd3f`, `call-webhook.ts` linhas 20-31 e 80-92):** o `data` do `call_webhook` é `{ ...event.payload, lead, contact }`, onde `event.payload` é `{ lead_id, value_cents }` (o que o trigger grava), `lead` é a projeção `id, title, status, pipeline_id, stage_id, value_cents, currency, tags, custom_fields, source, created_at` e `contact` é `id, name, display_name, email, phone_number, tags, created_at`. O exemplo abaixo mostra exatamente isso, mais o que é **novo**. Diferenças em relação ao que a §2.8 prometia, e que o **G6** passa a fazer:
1. **`event_id` não existe hoje** (nem no corpo, nem em cabeçalho; só o `engine.ts` o usa em log). O G6 o inclui em `data.event_id` e também no cabeçalho `X-Deskcomm-Event-Id`, com o `id` da linha de `event_log`.
2. **O bloco `faturamento` não existe.** O G6 o acrescenta **só quando** o evento é `lead.won` e a chave da organização está ligada, montado por um serializador novo (`lib/webhooks/ganho-faturamento.ts`) chamado de dentro do `call_webhook`; para qualquer outro evento, ou com a chave desligada, o corpo fica **idêntico ao de hoje** (CA-1).
3. **`pipeline` e `stage` não saem**: o `buildContext` os hidrata para `lead.won`, mas a ação não os projeta. Fora do contrato do `agents_law` (que identifica por `empresa_emissora_id`); registrado para ninguém supor que saem.
4. O `data` já tem `lead_id` e `value_cents` no topo (do payload do evento); o bloco novo repete `lead_id` por conveniência do consumidor.
5. **Só dispara onde há regra:** o `lead.won` só chega ao `agents_law` se a organização tiver uma regra de automação com a ação `call_webhook` para ele. O G6 **não** cria a regra sozinho; o **guia de ativação** (em `docs/integrations/webhook-ganho-agents-law.md`) diz, com estas palavras, que **(a) é preciso criar a regra `lead.won` → `call_webhook`** e que **(b) a deduplicação é pelo `X-Deskcomm-Event-Id` (o mesmo valor de `data.event_id`), nunca pelo `occurred_at`**.
Nota: o `lead.custom_fields` projetado inclui o texto digitado das parcelas e o **id** do serviço; o consumidor deve ler `faturamento.parcelas` e `faturamento.servico_id`, não o `custom_fields`.

**Contrato previsto** (o arquivo `docs/integrations/webhook-ganho-agents-law.md` **nasce no G6** e documenta isto, a semântica de `event_id` e a de `empresa_emissora_id`/`servico_id`).
Exemplo **fictício e completo** (nomes, ids, e-mail e valores inventados; nada de cliente real):

```json
{
  "event": "lead.won",
  "occurred_at": "2027-01-10T14:32:05.120Z",
  "data": {
    "event_id": "6f1c2b9e-3a7d-4e58-9c0b-2d4f8a1e7b35",
    "lead_id": "0b8d5c1e-7a42-4f63-8e19-5c3a9d2f6b70",
    "value_cents": 150000,
    "lead": {
      "id": "0b8d5c1e-7a42-4f63-8e19-5c3a9d2f6b70",
      "title": "Registro de marca - Padaria Exemplo",
      "status": "won",
      "pipeline_id": "a3e7f4d2-19c8-4b05-8d6a-7e2b1c9f0a44",
      "stage_id": "c9d1e5f7-2b38-4a60-9e14-8f7a3b6c2d05",
      "value_cents": 150000,
      "currency": "BRL",
      "tags": [],
      "custom_fields": { "faturamento_empresa": "emp_montanes", "faturamento_servico": "SRV00022" },
      "source": "whatsapp",
      "created_at": "2027-01-04T10:05:11.000Z"
    },
    "contact": {
      "id": "d4a6b8c0-5e72-4f91-a3b8-1c0d9e7f2a63",
      "name": "Maria Exemplo",
      "display_name": "Maria",
      "email": "maria@padaria-exemplo.example",
      "phone_number": "5511999990000",
      "tags": [],
      "created_at": "2026-12-20T09:00:00.000Z"
    },
    "faturamento": {
      "lead_id": "0b8d5c1e-7a42-4f63-8e19-5c3a9d2f6b70",
      "contact_id": "d4a6b8c0-5e72-4f91-a3b8-1c0d9e7f2a63",
      "company_id": "e2f4a6b8-9c10-4d37-8b5e-3a1c7d9f0e82",
      "owner_user_id": "f7b9c1d3-6e48-4a25-9d70-4b2e8a0c5f16",
      "pagador": "empresa",
      "empresa_emissora_id": "emp_montanes",
      "servico_id": "SRV00022",
      "valor_total_cents": 150000,
      "currency": "BRL",
      "parcelas": [
        { "vencimento": "2027-02-10", "valor_cents": 75000, "forma": "BOLETO" },
        { "vencimento": "2027-03-10", "valor_cents": 75000, "forma": "BOLETO" }
      ],
      "descricao": "Registro da marca Padaria Exemplo, classe 30, com acompanhamento até a concessão."
    }
  }
}
```
Cabeçalhos: `Content-Type: application/json`, `X-Deskcomm-Event: lead.won`, `X-Deskcomm-Signature: <hmac sha256 hex do corpo>`. Teste que reprova qualquer sequência de 11 ou 14 dígitos no payload (CA-7) e outro que prova que `servico_id` é o id e não o nome (CA-14). **NV-9 fechado** (cadeia e diferenças acima): o `lead.won` sai pelo envelope do `call_webhook`.

### 2.9 Busca do documento do pagador (RF-16, revisão 2 do dono, bloqueante)
O webhook não leva CPF/CNPJ (RF-15). Para emitir, o `agents_law` precisa do documento; o desenho dá a ele **uma busca autenticada e auditada**, e não um campo no payload.

**`GET /api/v1/leads/{id}/faturamento`** (nome a fixar). Resposta de sucesso (dados fictícios):
```json
{ "data": { "lead_id": "0b8d5c1e-7a42-4f63-8e19-5c3a9d2f6b70", "pagador": {
    "tipo": "empresa", "id": "e2f4a6b8-9c10-4d37-8b5e-3a1c7d9f0e82", "nome": "Padaria Exemplo Ltda",
    "documento": { "tipo": "cnpj", "numero": "12345678000195" },
    "email": "financeiro@padaria-exemplo.example",
    "endereco": { "postal_code": "01000000", "street": "Rua das Palmeiras", "street_number": "100",
                  "address_complement": null, "district": "Centro", "city": "São Paulo", "state": "SP" } } } }
```
(o `numero` do exemplo é um número de teste público inventado; numa resposta real é o documento do pagador).

- **Autenticação, e o que o repo tem hoje (medido):** as rotas `/api/v1/*` de usuário são **só de sessão** (`requireRole` resolve o papel por cookie); o bearer `tok_...` (tabela `api_tokens`, coluna `scopes jsonb`) só é consumido hoje pelo
  **MCP** (`lib/mcp/auth.ts`). **Logo esta rota exige um caminho novo de autenticação por token em REST**: um helper (ex.: `requireTokenScope("faturamento:read")`) que reutiliza a verificação do hash do `api_tokens`, recusa token
  revogado ou expirado e resolve a `organization_id` **do token** (nunca do path nem do body). O CLAUDE.md já promete "auth dual", mas a REST hoje cumpre só a metade cookie. **NV-10 (medido):** o token é criado por `POST /api/v1/settings/api-tokens` (`app/api/v1/settings/api-tokens/route.ts`, via `fn_criar_api_token`), e o schema aceita `scopes: z.array(z.string()).min(1)`, **texto livre, sem lista fechada**; logo o `faturamento:read` já pode ser concedido hoje, e o G6 deve **fechar a lista** (enum) para o escopo não depender de grafia. **NV-11:** o token também carrega `department_scope`; a rota precisa respeitar o alcance de departamento do token (um token restrito a departamentos não pode revelar o pagador de negócio de fora deles). Conferir `lib/mcp/alcance-do-token.ts` e reutilizar a mesma régua.
- **O que a doutrina do repo exige desta rota (CLAUDE.md, "API REST" e "Auth & RBAC"), sem exceção:** (i) o token vem **só** no cabeçalho `Authorization: Bearer tok_...`; **nunca em query string** (uma chamada com o token na query é recusada e **não** é processada: ele vazaria em log da hospedagem); (ii) o servidor compara o **hash SHA-256** do que chegou com `api_tokens.token_hash` (o texto do token nunca é gravado nem logado; comparação em tempo constante); (iii) o escopo exigido é `faturamento:read`, **do enum fechado do G6** (um escopo de grafia diferente não vale); (iv) **cada consulta** é auditada, a que revela (`lead.faturamento_revealed`) e a recusada (`lead.faturamento_reveal_denied`: sem escopo, selo ausente, negócio de outra organização), sem dado sensível; (v) **rate limit** com `X-RateLimit-*` em toda resposta e `Retry-After` no 429; (vi) `X-Request-Id` em toda resposta, correlacionado com o audit.
- **Escopo próprio.** Só o escopo `faturamento:read`; ele **não** dá nenhuma outra leitura nem escrita, e um token de usuário comum (sessão) **não** passa nesta rota. Sem cookie.
- **Só para negócio ganho com selo válido.** Responde apenas se `status = 'won'` **e** houver o selo **consumido** da transição (§6: o selo consumido **não é apagado**, guarda `consumido_em`). Negócio aberto, perdido, ou ganho **sem** selo (ganho antes da chave, RF-14,
  com a chave desligada, ou com o selo já expurgado) → recusa (`409 won_not_sealed`, sem dados). **Decisão do dono (Q10, 2026-12-09): aceito.** O `agents_law` não fatura o que não passou pela regra. **O caminho para o ganho sem selo é humano:** um **`manager`+** abre o contato e **revela o CPF pelo P2** (`POST /contacts/{id}/cpf/reveal`, com **motivo escrito**, auditado como `contact.cpf_revealed`); o CNPJ de empresa já aparece a quem lê a empresa. O faturamento desse negócio é feito à mão, fora da busca. Negócio de outra organização → `404` (não revela). Isto liga a busca ao portão do G3: o documento só sai de um negócio que passou pela regra.
- **Revelação pelo fluxo do P2.** O CPF é decifrado por `lib/contacts/cpf.ts` (o mesmo caminho da revelação do P2); o CNPJ de empresa é coluna comum e sai direto. A regra de papel do P2 (`manager`+ **e** motivo escrito, `lib/contacts/cpf-papeis.ts`) é **de pessoa**; para máquina quem autoriza é o escopo do token, e o "motivo" é fixo (`integracao_faturamento`). Decisão declarada: **não** se reaproveita `POST /contacts/{id}/cpf/reveal` (é de sessão e de gerente).
- **Auditoria da revelação.** Cada resposta de sucesso grava `lead.faturamento_revealed` em `api_audit_log` (ação nova em `lib/audit/actions.ts`): `actor` = o **token** (tipo `token`, id do `api_tokens`), `organization_id` do token, `resource` = o negócio, `metadata`: `{ lead_id, pagador: "empresa"|"contato", documento_tipo: "cpf"|"cnpj", request_id }`. **Nunca o número.** Falha de gravação do audit gera alerta Sentry e **não** bloqueia a resposta (regra do repo); a tentativa recusada também audita (`lead.faturamento_reveal_denied`, sem dados).
- **Rate limit** (Upstash, sliding window, **por token**) com `X-RateLimit-*` e `Retry-After` em 429, e **`X-Request-Id`** em toda resposta, como as demais rotas. Limite proposto: 60 por minuto por token (a fixar no G6). `Cache-Control: no-store` no sucesso.
- **Provas (G6):** teste de **isolamento entre 2 organizações** (token da A não alcança negócio da B, nem por id adivinhado); teste que **reprova 11 ou 14 dígitos em log e audit** durante uma chamada de sucesso (só o corpo da resposta os tem); teste de escopo (sem escopo, expirado e revogado); teste do 409 para negócio aberto/ganho sem selo; e **spec de e2e** que chama a rota com um token real num Supabase local.

## 3. API / MCP
| Rota | Mudança |
|---|---|
| `POST /leads/{id}/win`, `PATCH /leads/{id}` (stage), `POST /leads/{id}/move`, `/leads/bulk`, `/pipelines/{id}/board`, `/leads/import`, `webhooks/in/{token}` | passam pela função e devolvem `won_requirements_missing`; `bulk` e `import` devolvem **por linha** |
| MCP `crm_win_lead`/`crm_move_lead` e a capacidade de encerramento da IA | idem; ferramenta recusada devolve a lista de faltas ao agente |
| `PATCH /settings/faturamento` (novo) | liga/desliga + semeadura, `admin` |
| `GET/PUT /settings/faturamento/catalogo` (novo) | catálogo **por empresa**: `empresas[]` com `formas` e `servicos[]` (ids únicos), `admin` |
| `GET /leads/{id}/faturamento` (novo, §2.9) | documento e dados do pagador; **só bearer de escopo `faturamento:read`**; só negócio ganho com selo; audita `lead.faturamento_revealed` |

## 4. Telas
Configurações › Organização: interruptor, catálogo de empresas (cada uma com suas formas e seus serviços, cada serviço com seu id), aviso de colisões. Editor de campo do funil: `required_on_won`, `placeholder`,
`help`. Quadro/ficha: o diálogo do §2.7. Central: texto do novo tipo, com destino no negócio.

## 5. Sistema Vivo (checklist)
1. **Não é ilha:** entrada = tentativa de ganho por qualquer origem; saída = ganho, recusa auditada, item na Central e evento `lead.won` com o bloco de faturamento.
2. **Continuidade IA↔humano:** a recusa à IA volta ao agente como lista de faltas e abre item para o humano (RF-12).
3. **Log visível:** `lead.won_refused` em audit **e** atividade na timeline do negócio (o que faltou), não só em `api_audit_log`.
4. **Nenhuma demanda sem próximo passo:** o item da Central é o próximo passo de quem foi barrado.
5. **Informação com propósito:** a lista de faltas diz campo e onde corrigir, nunca o valor.
6. **Configuração com superfície:** chave, catálogo (empresas, serviços e formas) têm tela (§4). O token de escopo `faturamento:read` é criado pela tela de tokens existente (NV-10, medido).
7. **Todo laço se fecha:** o item fecha sozinho quando o negócio ganha; a medição de quantos ganhos foram barrados fica no audit.
Mapa vivo: peça nova `validar-ganho` com arestas para `encerramento`, `automation/engine`, `webhooks/in`, `mcp/tools/leads`, Central e `event_log`.

## 6. Schema (resumo; só após a aprovação)
`lead_won_checks` com `estado_hash` (Q1=C), `fn_ganho_estado_hash(crm_leads)` (sobre `NEW`), `fn_ganho_estado_hash_proposto`, `fn_lead_won_selar`, `fn_ganhar_com_dados` (`security definer`, só `service_role`), trigger de transição nas três portas (a porta do `INSERT` recusa sempre), tipo `won_requirements_missing` em `agent_inbox_items`, guarda da chave, função de
semeadura; **o selo consumido não é apagado na transição** (guarda `consumido_em`, porque a busca do §2.9 prova "ganho com selo" por ele) **e é expurgado depois**: função `fn_expurgar_selos_de_ganho` (`security definer`, só `service_role`, as duas revogações), chamada em lotes pelo cron **`app/api/v1/cron/data-retention`** já existente (diário, mesmo molde de `fn_expurgar_nonces_de_oauth`), apagando (a) o selo **consumido** há mais de **90 dias** (padrão; **piso de 30 dias dentro do corpo**, não em quem chama) e (b) o selo **nunca consumido** com mais de **7 dias** (a validade é de ~60 s; os 7 dias dão folga a uma queda do consumidor ou a uma regra de `call_webhook` desligada num fim de semana). Os dois prazos são knobs em `lib/retencao/politica.ts` (`RETENCAO_SELO_GANHO_DIAS_PADRAO`/`_PISO` para o consumido, `RETENCAO_SELO_NAO_CONSUMIDO_DIAS_PADRAO`/`_PISO` para o nunca consumido), e **cada piso mora dentro do corpo da função** (30 dias para o consumido, 1 dia para o nunca consumido), não em quem a chama. A rodada que nada apagou **não audita**; a que apagou grava a contagem (guarda de `tests/unit/cron-audita-so-quando-ha-efeito.test.ts`). **Consequência declarada:** passados os 90 dias, a busca do §2.9 responde `409 won_not_sealed` para aquele negócio, e vale o caminho humano do Q10; tripla de migration; as **duas** revogações de `EXECUTE` nas funções novas; teste de isolamento entre organizações para `lead_won_checks`.
