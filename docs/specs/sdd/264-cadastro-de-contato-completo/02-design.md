# 02 — Design

## 1. O que existe (medido em `7e194be6d`, por leitura)

| # | Fato | Onde |
|---|---|---|
| F1 | `contacts` tem `phone_number` (um, CHECK E.164 `^\+\d{8,15}$`), `cpf_encrypted bytea` + `cpf_hash` (CHECK: os dois nulos ou os dois preenchidos), `birthdate date`, `company_id` (0247, FK composta). Índices únicos parciais por organização em `cpf_hash`, `email_normalized` e `phone_number`, todos `where is_merged_into is null`. | `baseline.sql:1324`, `:2886-2894`, `:23803-23825` |
| F2 | **`encrypt_cpf` e `decrypt_cpf` não existem** em `supabase/` (zero ocorrências). `encryptCpfSql` engole o erro com `console.warn` e devolve `null`; o `insert` então grava `cpf_hash` sem `cpf_encrypted`, o que o CHECK de F1 **proíbe**. `CPF_ENCRYPTION_KEY` está só no `.env.example`, no instalador e nos docs: nenhum código a lê. A pendência está registrada como "S-05.01 deferred" em `docs/stories/epics/EPIC-05-customer-360.md:33`. | `lib/contacts/cpf.ts`, `app/api/v1/contacts/_handler.ts:411-415,563-567`, `import/route.ts:247` |
| F3 | O `cpf_hash` é `sha256` do CPF normalizado, sem chave, e `cpf_hash` está em `SELECT_COLS`, ou seja, sai nas leituras da REST. | `lib/contacts/cpf.ts`, `_handler.ts:35` |
| F4 | A leitura com `x-decrypt-purpose` só decifra para `manager`+, mas audita como `contact.updated` e **só quando o papel passa**; a tentativa negada não deixa rastro. | `_handler.ts:304-345` |
| F5 | `PATCH` aceita `cpf` (validado por `isValidCpf`: dígitos, repetidos, verificadores) e **não** trata colisão: o índice único estoura `23505` e vira `500 internal_error`. Não há campo de CPF na ficha; só na criação. | `_handler.ts:563`, `NewContactDialog.tsx:110` |
| F6 | `birthdate`: criação e PATCH aceitam `^\d{4}-\d{2}-\d{2}$` e **só isso** (sem calendário real, sem "não futura"); nenhuma tela mostra. Exportação LGPD, anonimização e mesclagem já tratam a coluna. | `lib/schemas/contacts.ts:59`, `export-collector.ts:369`, `fn_lgpd_anonymize_contact`, `fn_mesclar_contatos` |
| F7 | `phone_number` é lido em **127 arquivos** de `app/ lib/ workers/ components/ hooks/ scripts/` (fora testes). `fn_upsert_wa_contact` acha o contato por `wa_lid` e depois por `phone_number` (com a variante do 9º dígito), só entre contatos vivos. | `git grep`, `baseline.sql:13510` |
| F8 | `fn_mesclar_contatos` herda do absorvido, por `coalesce`: nome, apelido, nascimento, e-mail, **telefone só se o principal não tem**, empresa (uma), endereço (tudo ou nada). **CPF e `consent` não são herdados, de propósito.** O telefone do absorvido, quando o principal já tem um, fica na lápide e se perde. | `baseline.sql:24215-24560` |
| F9 | Anonimização tem dois caminhos: `fn_lgpd_anonymize_contact` (zera nome, e-mail, telefone, CPF, nascimento) e a cascata `fn_lgpd_cascade_redact_contact`. Os efeitos da #171 estão **pendurados no fato** `is_anonymized` por gatilho (`trg_contacts_anonimizado_desvincula_empresa`, BEFORE; `trg_contacts_anonimizado_avisa_empresa`, AFTER), o que cobre os dois caminhos. | `baseline.sql:23143-23190`, `:24200`, `:24585` |
| F10 | `crm_companies` (0247/0248): RLS `select` da organização, `insert/update` `agent`+, `delete` `manager`+, mais as três políticas restritivas de suporte somente-leitura. Tem `unique (organization_id, id)`. **`contacts` não tem** `unique (organization_id, id)`. | `baseline.sql:23779-23852` |
| F11 | A busca (`GET /contacts?search=`) é um `or` de colunas de `contacts` (nome, apelido, e-mail, `phone_number` com variantes, `cpf_hash` quando 11 dígitos). | `_handler.ts:135-165` |
| F12 | Importação CSV já reconhece `nome, telefone, email, cpf, nascimento, tags` (mensagem de erro em `ImportContactsDialog.tsx:71`), deduplica por telefone (variantes) e e-mail, **não por CPF**, e trata `23505` como duplicado. | `import/route.ts:200-270` |
| F13 | MCP: `crm_get_contact` devolve `phone`, `cpf_available`, `consent`…; `crm_propose_contact_field` propõe `email`, `name` ou `phone_number` para uma pessoa confirmar. | `lib/mcp/tools/contacts.ts` |
| F14 | **`identity_resolution` não existe em código nem no baseline**; só em `docs/specs/02-spec-customer-360.md` e no PRD-02. A dedup real é: índices únicos (F1), `GET /contacts/duplicates`, `POST /contacts/merge` e a fila `merge_queue`. | `git grep identity_resolution` |
| F15 | **`mcp:pii` não existe** (zero ocorrências no repo). | `git grep "mcp:pii"` |
| F16 | Ações de auditoria de contato em `lib/audit/actions.ts`: `contact.created/updated/anonymized/merge_pending/merged/blocked/tags_changed/field_*`. Não há ação de CPF, de telefone extra nem de vínculo com empresa. | `lib/audit/actions.ts:57-110` |

**NÃO VERIFICADO (medir na primeira tarefa de cada PR; nada foi executado):**
1. **NV-1 — MEDIDO em 2026-12-07 (T0 do P2).** Num Postgres `pgvector/pgvector:pg15` com o `baseline.sql` aplicado (install), sem nenhuma RPC manual: `select proname from pg_proc where proname in ('encrypt_cpf','decrypt_cpf')` devolve **0 linhas**; o `insert` que o handler fazia quando `encryptCpfSql` devolvia `null` (só `cpf_hash`) falha com `new row for relation "contacts" violates check constraint "contacts_cpf_consistency"`, e nenhuma linha é gravada. Comando: a rotina de `scripts/test-db.sh` até aplicar o baseline, seguida desse `insert`. Consequência: em banco nascido do kit **não existe contato com CPF**, então não há legado para migrar (a Q6 só importa onde alguém criou a RPC à mão). A medida pela rota e pela tela, com o app rodando, é a do e2e `contato-cpf.spec.ts`, no CI.
2. **NV-2** — Que a técnica de "espelho com atalho" da §2.1 (`pg_trigger_depth()`) funciona do jeito descrito. Prova em `test:db` no PR de empresas; se falhar, vale o plano B da §2.1.
3. **NV-3** — O que a fila `merge_queue` e `GET /contacts/duplicates` comparam hoje (se olham telefone ou CPF além dos índices).
4. **NV-4** — Como a spec `263` (PR5, `fn_can_view_contact`) vai tratar contato fora do alcance; as tabelas novas desta spec precisam entrar na lista dela (§7).
5. **NV-5** — Custo de criar `unique (id, organization_id)` em `contacts` numa base grande (lock). Em self-host a tabela é pequena; medir o tempo em base com 100 mil linhas.
6. **NV-6** — Se o worker de envio e o agente leem o número só de `contacts.phone_number` (F7 diz que 127 arquivos o leem; a prova de que nenhum lê outra fonte é a varredura da §5.2).

## 2. Modelo de dados

### 2.0 Chave de apoio
```sql
create unique index if not exists uq_contacts_id_org on public.contacts (id, organization_id);
```
Precedente: `uq_api_tokens_id_org` (0252). É o alvo das FKs compostas abaixo. (NV-5.)

### 2.1 Empresas — `contact_companies` (fonte da verdade)

```
contact_companies
  organization_id  uuid not null  → organizations(id) on delete cascade
  contact_id       uuid not null
  company_id       uuid not null
  papel            text not null default 'outro'
                     check (papel in ('funcionario','socio','representante_legal','financeiro','outro'))
  is_primary       boolean not null default false
  created_by_user_id uuid references auth.users(id) on delete set null
  created_at       timestamptz not null default now()
  primary key (contact_id, company_id)
  foreign key (contact_id, organization_id) references contacts (id, organization_id) on delete cascade
  foreign key (company_id, organization_id) references crm_companies (id, organization_id) on delete cascade
  -- índices
  unique index uniq_contact_companies_principal on (contact_id) where is_primary
  index idx_contact_companies_company on (organization_id, company_id)
```

**`papel` é CHECK, não vocabulário aberto.** A regra do `CLAUDE.md` abre exceção só onde um clone pode ter linha com valor legado; a
tabela é nova, então não há legado. A lista nasce **fechada e pequena**; ampliar é um `drop constraint`/`add constraint` numa migration
(nenhuma linha viola a lista maior). O vocabulário entra em constante TypeScript compartilhada e **no** invariante
`tests/invariants/vocabulario-banco-x-typescript.test.ts`. (Q4 pede a lista final ao dono.)

**FK composta nos dois lados** (RF-1, CA-2): a checagem de FK não passa pela RLS, então é ela que recusa empresa ou contato de outra
organização — como na 0247. `on delete cascade` dos dois lados remove só o **vínculo**: apagar a empresa não apaga contato (RNF-2 da
#171), e o contato só se apaga quando o banco já o permite.

**Principal (no máximo um; se há vínculo, há um):**
- `BEFORE INSERT`: se o contato ainda não tem principal, a linha nova entra como principal.
- `AFTER DELETE` (e `UPDATE` que tira `is_primary`): se sobrou vínculo e nenhum é principal, o **mais antigo** (`created_at, company_id`) vira principal.
- Trocar o principal é uma função (`fn_contact_set_primary_company`) que, numa transação, tira a marca do antigo e põe no novo (o índice parcial único não permite os dois ao mesmo tempo; a ordem é: desmarca, depois marca).

**Destino de `contacts.company_id` — espelho derivado, não removido (DIRC):**
- Fonte = `contact_companies`. `contacts.company_id` passa a ser **derivado**: `AFTER INSERT/UPDATE/DELETE` em `contact_companies` regrava
  `contacts.company_id` = empresa principal (ou `null`).
- **Por que não remover a coluna:** o `agent.sh` reverte a imagem e **nunca o banco** (CLAUDE.md, marca própria). Uma imagem
  anterior lê e escreve `company_id`; se a coluna sumisse, o rollback quebraria o produto inteiro (CA-19, RNF-2).
  Padrão expand/contract: esta spec só **expande**. A retirada da coluna é uma major, depois que nenhuma imagem suportada a use.
- **Escrita direta na coluna pela imagem antiga:** um gatilho `BEFORE UPDATE OF company_id` em `contacts`, quando chamado **fora** do
  gatilho de espelho (`pg_trigger_depth() = 1`), converte a escrita em "vincular como principal" (ou "desvincular o principal" se
  `null`) e mantém a coluna igual ao principal. Um `AFTER INSERT` com `company_id` preenchido cria o vínculo principal. Assim, uma
  única fonte de verdade, e a imagem antiga continua funcionando. **(NV-2.)** Plano B, se o atalho se mostrar frágil: a coluna fica
  somente-leitura na imagem nova e o rollback é documentado como "reverter também a migration", com fragmento `exige_acao`.
- **Backfill** (idempotente, no apêndice do baseline, antes do bloco "VARREDURA anon"):
  ```sql
  insert into public.contact_companies (organization_id, contact_id, company_id, papel, is_primary)
  select c.organization_id, c.id, c.company_id, 'outro', true
    from public.contacts c
   where c.company_id is not null
  on conflict (contact_id, company_id) do nothing;
  ```
  Reaplicar é no-op. Nenhuma linha de `contacts` é reescrita.

**Mesclagem** (`fn_mesclar_contatos`, `create or replace`): os vínculos do absorvido entram no principal com
`insert … on conflict (contact_id, company_id) do nothing`; se conflito e o papel do principal é `outro`, vale o do absorvido; o
principal do contato principal **não muda**; se ele não tinha empresa, o vínculo principal mais antigo do absorvido é promovido. Os
vínculos do absorvido são apagados (a lápide não os carrega). A herança de `company_id` da 0247 sai do corpo da função (agora é
consequência do espelho).

**Anonimização** (generaliza Q1 e Q7 da #171, **no fato**, como a 0247/0249): a função do gatilho `AFTER` `fn_contato_anonimizado_avisa_empresa`
passa a percorrer **todos** os vínculos, abrir um aviso `company_data_review` por empresa (o índice único parcial já impede
repetição) e **depois** apagar os vínculos. A ordem importa: apagar antes de avisar perderia a lista de empresas.

**RLS** de `contact_companies`: `select` da organização (`fn_user_org_ids()`); `insert/update/delete` `agent`+ (`fn_role_at_least(...,'agent')`),
mais as três políticas restritivas de suporte somente-leitura (`fn_support_write_allowed`). `revoke all … from anon, authenticated`
seguido do `grant` mínimo, como a 0247. **Funções novas:** as duas origens de `EXECUTE` revogadas (`public` e `anon`).

### 2.2 Telefones — `contacts.phone_number` é a fonte; `contact_phones` guarda só os EXTRAS

Duas formas foram pesadas:

| | **A (escolhida)** — principal na coluna, extras na tabela | B — todos na tabela, `phone_number` derivado |
|---|---|---|
| Fonte do principal | `contacts.phone_number` | `contact_phones where is_primary` |
| Backfill | **nenhum** | copiar o `phone_number` de todo contato |
| Raio de mudança | zero arquivos dos 127 que leem `phone_number` | espelho por gatilho + atalho de escrita para os 127 |
| Ingestão do WhatsApp (índice único, `fn_upsert_wa_contact`) | **intocada** | precisa ser repensada |
| Risco de duas fontes divergirem | não existe (o principal tem um lugar só) | existe (espelho) |

**Escolha A.** Diferença deliberada em relação a empresas (§2.1): empresa é uma **relação com atributos** (papel, principal), a
natureza de uma tabela de junção; o telefone principal é o **identificador de comunicação** com índice único, 127 leitores e a
ingestão, o que só uma coluna sustenta sem espelho. (Q1 pede a confirmação do dono; o pedido citava um backfill que, em A, não é necessário.)

```
contact_phones            -- SÓ telefones de cadastro
  organization_id  uuid not null → organizations(id) on delete cascade
  id               uuid primary key default gen_random_uuid()
  contact_id       uuid not null
  phone_number     text not null check (phone_number ~ '^\+\d{8,15}$')
  kind             text not null default 'celular'
                     check (kind in ('celular','fixo','comercial','outro'))
  created_by_user_id uuid references auth.users(id) on delete set null
  created_at       timestamptz not null default now()
  unique (contact_id, phone_number)
  foreign key (contact_id, organization_id) references contacts (id, organization_id) on delete cascade
  index (organization_id, phone_number)             -- busca por extra
```

- **Sem índice único por organização.** Duas pessoas podem dividir um número fixo da empresa ou da família. A tela **avisa** (nunca bloqueia)
  quando o número já está em outro contato **que quem digita pode ver**; fora do alcance, não avisa (coerente com a D7 da spec 263).
- **Normalização na API**, não no CHECK: o mesmo `canonicalPhoneBR` e as variantes de 9º dígito de hoje. O extra **não pode** coincidir com o
  principal do mesmo contato, nem com variante dele; um gatilho `BEFORE` recusa (`phone_is_primary`).
- **Limite de 10 extras por contato** (gatilho de contagem; a API devolve 409 `phone_limit`).
- **Trocar o principal** (`fn_contact_set_primary_phone(org, contact, phone_id)`, `security definer`): numa transação, move o
  `phone_number` atual para `contact_phones` e promove o extra a `phone_number`. **Recusa** (`409 primary_phone_locked`) se o contato
  tem **qualquer conversa** ou tem `source_metadata->>'waha_lid'`/`source = 'whatsapp'`. Motivo: o contato é achado pela ingestão
  **por esse número**; mudá-lo faria a próxima mensagem do número antigo criar **um contato novo**, duplicando o que a mesclagem
  existe para desfazer. É a materialização da D3 ("o número de chegada é o principal, automaticamente"). (Q3.)
- **Criação** com vários telefones: a API recebe `phone_number` (o principal, escolhido na tela) e `extra_phones[]`. A tela guarda "qual é o
  principal" como a posição do radio; o servidor grava a coluna e a tabela.

**Consequência a dizer em voz alta (D2):** mensagem que chega de um número extra **não acha** o contato e cria outro (CA-7). É a regra do
dono. Para que isso não vire duplicata silenciosa, a Q2 propõe uma **sugestão** (não automática) na fila de mesclagem.

**Mesclagem** (RF-11): os extras do absorvido entram no principal (`on conflict do nothing`), respeitando o limite (excedente vai para o
relatório da mesclagem, não falha a mesclagem). O `phone_number` do absorvido, **quando diferente do principal**, também vira extra do
principal, em vez de ficar na lápide. Hoje ele se perde (F8); esta é uma mudança de comportamento a confirmar (Q8).

**Anonimização:** gatilho `AFTER UPDATE OF is_anonymized` apaga `contact_phones` do contato (padrão "no fato" de F9), cobrindo os dois caminhos.

**Busca:** o handler faz uma segunda consulta em `contact_phones` (`ilike` e variantes, escopo `organization_id`) e junta os `contact_id` ao `or`
(`id.in.(…)`); não dá para misturar coluna do pai e do filho num `or` do PostgREST. Ordem de grandeza: só extras, tabela pequena;
medir (NV-5). O MCP `crm_search_contacts` usa o mesmo handler.

### 2.3 CPF — consertar a cifra e fechar o ciclo

**A cifra sai do banco e vai para o servidor.** O desenho original (`docs/specs/02-spec-customer-360.md:72,118`) previa `pgp_sym_encrypt` com
`current_setting('app.cpf_key')`. Isso exige configurar um parâmetro de banco que o Supabase gerenciado não oferece de forma portátil
e deixaria a chave dentro do servidor de banco. Escolha:

- **Cifrar no servidor da aplicação** (Node `crypto`, AES-256-GCM) com a `CPF_ENCRYPTION_KEY` que o instalador **já gera**
  (`install.sh`; está no `.env`). O `cpf_encrypted bytea` guarda `versão ‖ nonce ‖ texto cifrado ‖ tag`. A chave nunca entra no banco, no log, nem em dump.
- **`cpf_hash` vira HMAC-SHA256** do CPF normalizado, com uma chave derivada da mesma `CPF_ENCRYPTION_KEY` (derivação com rótulo próprio), e
  **deixa de sair** nas respostas da REST (sai de `SELECT_COLS`; a API expõe `cpf_available` e `cpf_masked`). A busca por CPF e o índice
  único continuam funcionando sobre o hash.
- O CHECK `contacts_cpf_consistency` **fica** (cifrado e hash juntos), e agora a aplicação o cumpre.
- **Legado:** se existirem linhas com `cpf_hash` sha256 antigo, o novo hash não bate. A T0 mede (NV-1); a Q6 decide entre um script de
  re-hash (decifrando, se houver `cpf_encrypted`) ou pedir o CPF de novo. Sem linhas, a troca é livre. Para não misturar os dois
  algoritmos, entra a coluna `cpf_hash_v smallint not null default 2` só se a medição achar legado.

**Exibição e papéis** (proposta; Q5 pede a confirmação):

| | `viewer` | `agent` | `manager` | `admin` |
|---|---|---|---|---|
| Vê "tem CPF" | sim | sim | sim | sim |
| Vê máscara (`•••.•••.•••-25`) | não | sim | sim | sim |
| **Revela completo** (motivo + audit) | não | não | **sim** | **sim** |
| Informa CPF onde não há | não | sim | sim | sim |
| Troca / apaga CPF existente | não | não | **sim** | **sim** |

- **Revelar:** `POST /api/v1/contacts/{id}/cpf/reveal { purpose }` (não é mais um `GET` com header: revelar tem efeito — gera auditoria — e
  `GET` não deve ter). Resposta com `Cache-Control: no-store`; a tela mostra o valor por 30 segundos e o esconde. Audita
  `contact.cpf_revealed` (sucesso) e `contact.cpf_reveal_denied` (papel insuficiente), com `purpose`, **nunca** o CPF.
  O caminho antigo `GET … x-decrypt-purpose` é mantido por compatibilidade, passa pela mesma função e audita com as mesmas ações.
- **Editar:** `PATCH` com `cpf`. A validação é a que existe (`isValidCpf`: dígitos, repetidos, verificadores), agora também no cliente.
  Audita `contact.cpf_changed` com `old_masked`/`new_masked`.
- **Colisão** (RF-17): antes de gravar, procura contato vivo da organização com o mesmo hash. Achou: `409 cpf_in_use` com
  `details.contact_id` **só se quem pediu pode ver aquele contato** (hoje, todos da organização; depois da spec 263, só no alcance —
  fora dele, `cpf_in_use` sem `contact_id`, e vale o contrato `fn_contact_exists_by_document` do PR5 dela). Condição de corrida:
  `23505` do índice único é capturado e vira o mesmo 409 (nunca 500). A tela oferece **Mesclar** (`manager`+, abre o fluxo existente de
  `POST /contacts/merge`) ou **Pedir mesclagem** (`agent`: grava em `merge_queue` com `contact.merge_pending`).
- **Mesclagem não herda CPF** (F8, de propósito): continua assim. Se o principal não tem CPF e o absorvido tem, a tela de mesclagem
  **mostra** isso e oferece "copiar o CPF do absorvido" como ato explícito (feito pelo servidor, com audit), nunca automático.

### 2.4 Nascimento
Sem schema novo. Zod: data real (`YYYY-MM-DD` que existe no calendário), `<=` hoje no fuso da organização, `>= 1900-01-01`; mensagem clara (400).
A **idade** é calculada na exibição (DIRC: calcular, não gravar). `birthdate` entra na lista de campos sensíveis do audit de
`contact.updated` (`old_birthdate`/`new_birthdate`), ao lado de `email`, `phone_number`, `name`, `company_id`. Exportação LGPD, anonimização
e mesclagem já cobrem a coluna (F6); a tarefa é **provar** com teste, não alterar.

### 2.5 API REST `/api/v1`
| Rota | Mudança |
|---|---|
| `GET /contacts/{id}` | + `birthdate`, `phones: [{id\|null, phone_number, kind, is_primary}]` (o principal sintetizado da coluna, `id` nulo), `companies: [{company_id, name, papel, is_primary}]`, `cpf_available`, `cpf_masked` (conforme papel). **Sai** `cpf_hash`. |
| `GET /contacts` (lista) | + `company_id` principal (como hoje) e `phone_number` principal. Extras e vínculos **não** entram na lista (custo). Busca acha por extra. |
| `POST /contacts`, `PATCH /contacts/{id}` | `phone_number` (principal), `extra_phones[]` na criação, `cpf`, `birthdate`, `company_ids` **não**: vínculos têm rota própria (abaixo). `company_id` segue aceito (principal), por compatibilidade. |
| `POST /contacts/{id}/phones`, `PATCH`/`DELETE …/phones/{phone_id}` | CRUD dos extras. |
| `POST …/phones/{phone_id}/make-primary` | `fn_contact_set_primary_phone`; `409 primary_phone_locked`. |
| `POST /contacts/{id}/companies {company_id, papel?, is_primary?}`, `PATCH`/`DELETE …/companies/{company_id}` | Vínculos. |
| `GET /companies/{id}/contacts` | Contatos ligados, com papel, paginado por cursor. Respeita a visibilidade do contato. |
| `POST /contacts/{id}/cpf/reveal` | Ver §2.3. |
| `POST /contacts/import` | Colunas novas (§2.7). |

Erros novos em `lib/api/errors.ts`: `cpf_in_use`, `primary_phone_locked`, `phone_is_primary`, `phone_limit`, `company_link_exists`. `Idempotency-Key`
vale nos `POST` de criação. Toda mutação audita (`contact.phone_added|changed|removed`, `contact.primary_phone_changed`,
`contact.company_linked|unlinked|link_changed`, `contact.cpf_changed|cpf_revealed|cpf_reveal_denied`; entram em `lib/audit/actions.ts`).

### 2.6 MCP
- `crm_get_contact`: + `birthdate`, `phones` (principal e extras, com `is_primary`), `companies` (id, nome, papel, principal), `cpf_available`, `cpf_masked` para `agent`+.
  **CPF completo nunca**. Não se cria `mcp:pii` (F15): quem precisar do CPF completo usa a tela, onde há papel, motivo e auditoria (Q9).
- `crm_search_contacts`: acha por telefone extra (mesmo handler). Devolve o `phone` principal.
- Nenhuma ferramenta nova de escrita. `crm_propose_contact_field` não muda; **registro de risco**: ela propõe trocar o `phone_number`
  (principal) e quem confirma é uma pessoa; a confirmação passa pela regra `primary_phone_locked` quando o contato tem conversa.
- Toda ferramenta tocada continua classificada em `tests/unit/mcp-toda-ferramenta-classificada.test.ts` (CA-10 da #67) e respeita o alcance do token (`lib/mcp/alcance-dos-retornos.ts`).

### 2.7 Importação CSV
Colunas reconhecidas hoje: `nome, telefone, email, cpf, nascimento, tags`. Passam a existir:
- `telefones_extras`: números separados por `;` (cada um normalizado como o principal; entram como `celular`; duplicata do principal é descartada com aviso).
- `empresas`: itens separados por `;`; cada item é um **CNPJ** (preferido, 14 caracteres) ou um **nome** exato (sem diferenciar maiúsculas). Casa com
  empresa existente da organização. **Empresa desconhecida não é criada** (Q7): a linha entra **sem** esse vínculo e o relatório final lista "empresa não encontrada: …".
  O primeiro item vira o principal. Papel `outro`.
- CPF e nascimento já são aceitos; passam a funcionar (T0 do CPF) e a validar como na tela. **CPF entra na deduplicação da importação** (hoje só telefone e e-mail), e linha com CPF já existente é pulada com o motivo.
- Telefones extras **não** entram na deduplicação da importação (D2).
O limite de 500 linhas e o contrato de erro por linha não mudam.

## 3. Telas
- **Criação** (`NewContactDialog`): lista de telefones (+ adicionar, até 11 no total; um **radio "Principal"**; o primeiro é o principal por padrão),
  CPF com máscara de digitação e validação ao sair do campo, nascimento (`type="date"`, máximo hoje), empresas (vários, cada uma com papel,
  `CompanyPicker` existente com "cadastrar na hora"; a primeira é a principal).
- **Ficha do contato** (`app/app/contacts/[id]/_client.tsx`): seção **Dados pessoais** com nascimento (e a idade), CPF (máscara; botão **Mostrar** para `manager`+ abre um diálogo que exige o motivo);
  seção **Telefones** (o principal com selo "WhatsApp · principal"; extras com tipo; adicionar, editar, remover; "Tornar principal" desabilitado,
  com a razão escrita, quando há conversa); seção **Empresas** (lista com papel e estrela de principal; adicionar, trocar papel, remover).
  Edição por `agent`+; `viewer` só lê.
- **Ficha da empresa** (`app/app/companies/[id]/_client.tsx`): a lista de contatos ligados, com papel e link; adicionar contato existente.
- **Importação**: texto de ajuda e modelo de CSV com as colunas novas; relatório com os avisos por linha.
- **Mesclagem**: mostra o que será somado (empresas, telefones) e o CPF do absorvido (ato explícito de copiar).
- **Textos**: tudo em `lib/i18n/dicionario.ts`. Nenhuma tela nova de menu: a **porta** é a ficha do contato e a da empresa (já em `lib/navigation/registry.ts`); nada novo a declarar, e `tests/unit/navegacao-completude.test.ts` segue verde.

## 4. Mapa de alterações por camada
| Camada | Arquivos (previstos) |
|---|---|
| Banco | uma migration por PR + apêndice no `baseline.sql` (antes do bloco "VARREDURA anon") + linha no `MANIFEST.md` |
| Domínio | `lib/contacts/{cpf,telefones,empresas-do-contato,nascimento}.ts` (novos), `lib/schemas/contacts.ts` |
| REST | `app/api/v1/contacts/**`, `app/api/v1/companies/[id]/contacts` |
| MCP | `lib/mcp/tools/contacts.ts` |
| UI | `components/contacts/*`, `app/app/contacts/[id]/_client.tsx`, `app/app/companies/[id]/_client.tsx` |
| LGPD | `lib/lgpd/export-collector.ts`, gatilhos de anonimização |
| Docs | `docs/testing/user-journey-map.md`, mapa vivo `docs/architecture/` (peças novas com ≥ 2 arestas), `docs/current-state.md` se as afirmações mudarem |

## 5. Riscos e como se fecham
1. **Cifra nova com legado** (Q6): medir antes (T0) e só então mexer em hash.
2. **Rollback de imagem com banco migrado**: expand/contract (§2.1); CA-19 prova com a imagem anterior rodando contra o banco novo.
3. **Telefone extra que vira "principal de fato"**: bloqueado por `primary_phone_locked` (§2.2).
4. **Varredura de leitores de `phone_number`** (NV-6): teste que falha se um leitor de envio usar `contact_phones`. Os extras são cadastro; nenhum caminho de envio os importa.
5. **Vazamento entre organizações pelas tabelas novas**: FK composta + RLS + teste de isolamento de 2 organizações em `tests/invariants/` (§3 de `03-testes.md`).

## 6. Living System Checklist
| Pergunta | Resposta (artefato concreto) |
|---|---|
| Entrada e saída | Entrada: ficha, criação, importação, REST, MCP. Saída: ficha da empresa (contatos), busca por telefone extra, exportação LGPD, `contact.updated` no `event_log`. |
| Emite atividade/log | `api_audit_log`: `contact.phone_*`, `contact.company_*`, `contact.cpf_*`; `event_log` `contact.updated` (já consumido). |
| Aparece na tela | Ficha do contato, ficha da empresa, diálogo de criação, relatório de importação, Central (`company_data_review` por empresa). |
| Porta na navegação | Ficha do contato e da empresa (já alcançáveis em `lib/navigation/registry.ts`). Nenhuma tela nova. |
| Mecanismo anti-morte | O vínculo principal se reponha sozinho (§2.1). Aviso na Central quando a anonimização deixa empresa com dado pessoal (já existe; passa a valer por empresa). Sugestão de mesclagem quando chega número que é extra de outro contato (Q2). |
| Laço de retorno (invariante 7) | Telefone extra errado: **nada acontece** com a comunicação (por desenho). Vínculo errado: o contato aparece na empresa errada e quem vê corrige; auditado. CPF repetido: vira mesclagem, não dado duplicado. Principal trocado indevidamente: recusado pelo banco. |
| Mapa vivo | `docs/architecture/contatos-completo.architecture.json`: `contact_companies` (arestas: `contacts`, `crm_companies`, mesclagem, anonimização, importação) e `contact_phones` (arestas: `contacts`, busca, mesclagem, anonimização, exportação LGPD). |

## 7. Relação com a spec `unidades-departamentos-funis` (263)
Lida em `origin/spec/unidades-departamentos-funis` (README e requisitos). **Não contradiz nem é contradita:**
- A visibilidade de contato por unidade/funil (D7, RF-7, `fn_can_view_contact`, PR5 dela) é **definida lá**. Esta spec não a altera.
- `contact_phones` e `contact_companies` são **filhas do contato** e devem herdar a visibilidade dele. **Pedido concreto para o PR5 da 263:** incluir as duas tabelas na lista de políticas de contatos e filhos, e a rota `GET /companies/{id}/contacts` na varredura de alcance.
- O `409 cpf_in_use` e a recusa de contato fora do alcance usam o mesmo contrato que o PR5 dela define (`fn_contact_exists_by_document`); antes dele existir, vale a visibilidade atual (organização inteira).
- As duas specs disputam números de migration: cada PR pega o próximo número livre **na hora de abrir**, e quem abrir depois renumera.
- A ficha da empresa e `crm_companies` continuam visíveis à organização inteira; se a 263 quiser restringir empresa por unidade, é decisão dela.
