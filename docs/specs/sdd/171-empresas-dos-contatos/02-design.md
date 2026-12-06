# 02 — Design

**Verificado em:** `f1ac145d4` · **Comando:** `git rev-parse --short HEAD`

## 1. O que existe hoje (verificado por leitura)
| Peça | Onde | Observação |
|---|---|---|
| `contacts` | `supabase/baseline.sql` (tabela) | Sem coluna de empresa. CPF cifrado + hash. Únicos parciais por organização (`uniq_contacts_org_*`) |
| `crm_leads` | idem | `contact_id` **anulável**; sem coluna de empresa |
| RLS de `contacts` | políticas por comando no apêndice do baseline | `select`, `insert` e `update` só por organização; `delete` é `manager`+ (`contacts_delete_manager`) |
| RLS de `crm_leads` | `crm_leads_select/insert/update/delete` | Leitura por `fn_can_view_lead` (o `agent` pode não ver o negócio de outro, conforme o modo da organização); escrita é `agent`+ |
| Apagar dados operacionais | `lib/settings/apagar-dados-operacionais.ts` | `RAIZES_DO_APAGAMENTO` é lista fixa: não alcançaria `crm_companies` |
| Exportação LGPD | `lib/lgpd/export-collector.ts` | Seleciona colunas fixas de `contacts`, sem `company_id` |
| Central de avisos | `agent_inbox_items`, `app/api/v1/ai/inbox/route.ts` | Leitura por `agent`+; `kind` tem CHECK e espelho `InboxKind` |
| Destino do aviso | `lib/ai/inbox-destino.ts` | Catálogo fechado: `REFERENCIAS_DE_AVISO` (por `ref_kind`) e `POLITICAS_DE_AVISO` (por `kind`). Referência fora da política aparece como contexto indisponível |
| Papel na API de contatos | `app/api/v1/contacts/route.ts`, `app/api/v1/contacts/[id]/route.ts` | `requireRole("agent")` para escrever |
| Escrita por papel no banco | apêndice do baseline (ex.: políticas `conversation_notes_*`) | `fn_user_org_ids` + `fn_role_at_least` por comando |
| Sessão de suporte somente leitura | políticas restritivas `support_write_*` + `fn_support_write_allowed` | Tabela nova com escrita precisa delas |
| Juntar duplicados | `fn_mesclar_contatos` (última definição no baseline) | Reponta toda FK **para** `contacts`; coluna nova **do** contato não é herdada sozinha |
| Anonimização | `app/api/v1/lgpd/anonymize/route.ts`, `lib/lgpd/redact-cascade.ts`, gatilhos `trg_contacts_anonimizado_*` | Vínculo novo precisa entrar aqui |
| Endereço | `contacts` e `crm_companies` | `contacts` (`baseline.sql:1324`) **não tem** coluna de endereço nem de inscrição; nenhuma das duas tabelas guarda localização |
| CNPJ da organização | `lib/schemas/settings.ts` | Texto livre; não encontrei validador de CNPJ no repo |
| Navegação | `lib/navigation/catalogo.ts` | "Contatos" no grupo `crm` |

**Medido na T0 (primeiro PR):** a varredura `tests/invariants/rls-completude-varredura.test.ts` reprova tabela
tenant-aware sem prova de isolamento (reprovou `crm_companies` até a tabela entrar em `PROVA_PROPRIA`). O laço de
policies de suporte do baseline roda antes de qualquer tabela nova, então as três policies `support_write_*` vão
escritas à mão no apêndice. A `zona-de-perigo-apaga-so-a-propria-org` fixa a lista de raízes e foi atualizada.

**Medido na T9 (endereço e inscrições):** a anonimização passa por **duas funções SQL**, `fn_lgpd_anonymize_contact` (o
passo 1 da rota `/lgpd/anonymize`) e `fn_lgpd_cascade_redact_contact` (a cascata, que o `redact-cascade` chama e o cron de
retenção usa), e as duas fazem `update public.contacts set is_anonymized = true`. O gatilho `BEFORE UPDATE OF is_anonymized`
dispara nas duas, então é o único ponto que precisa zerar o endereço: `tests/invariants/empresas-isolamento-e-papel.test.ts`
chama **as duas funções reais** e confere cada coluna. Quem lê `contacts` por lista fixa de colunas e precisava do endereço:
`SELECT_COLS` do handler de contatos e o `export-collector` (os dois atualizados). Os demais leitores (agenda, follow-up,
duplicados, importação, canais) pedem poucas colunas para o seu propósito e não usam endereço.

## 2. Decisão de design

### 2.1 O vínculo mora só no contato
`contacts.company_id`. O negócio já pertence a um contato, então a empresa de um lead é **calculada**
(doutrina DIRC), não copiada. Consequências declaradas: lead sem contato não pertence a empresa; se a
pessoa troca de empresa, os negócios antigos passam a aparecer na empresa nova.

### 2.2 Banco
Três migrations, cada uma com apêndice no `baseline.sql` e linha no `MANIFEST.md`:

1. `<ts>_0247_empresas_dos_contatos.sql`: a tabela, `contacts.company_id`, as policies e a anonimização e a mescla da
   empresa. **Já está na `develop` (#182).**
2. **`0248`, a do endereço e das inscrições (RF-7, RF-8), no PR seguinte.** É uma migration **nova**: a `0247` já foi
   aplicada e **não se edita**; o que ela não tem se corrige para a frente, com a `0248` e o apêndice idempotente no
   baseline (`add column if not exists`). O número é o próximo livre na hora (hoje, `0248`; `ls supabase/migrations`).
3. A do aviso da Q7, depois, com o número do momento.

O que o resto desta seção diz das colunas de endereço e das inscrições é o conteúdo da `0248`, e não da `0247`.

Abaixo, a forma final da tabela e das colunas, para leitura. **O que a `0248` executa são só os `alter table ... add column if not exists`**
(nas duas tabelas) e o `create or replace` do gatilho e da mescla; a FK composta e o resto já vieram na `0247`.

```sql
create table if not exists public.crm_companies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  legal_name text,
  cnpj text check (cnpj is null or cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$'),
  phone text,
  email text,
  website text,
  notes text,
  -- endereço (RF-7) e inscrições (RF-8): tudo texto, anulável
  postal_code text,
  street text,
  street_number text,
  address_complement text,
  district text,
  city text,
  state text,
  state_registration text,
  municipal_registration text,
  created_by_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index if not exists uniq_crm_companies_org_cnpj
  on public.crm_companies (organization_id, cnpj) where cnpj is not null;

alter table public.contacts add column if not exists company_id uuid;
-- endereço do contato (RF-7); o contato não tem inscrições
alter table public.contacts
  add column if not exists postal_code text,
  add column if not exists street text,
  add column if not exists street_number text,
  add column if not exists address_complement text,
  add column if not exists district text,
  add column if not exists city text,
  add column if not exists state text;
-- FK composta: o banco recusa contato apontando para empresa de OUTRA organização.
alter table public.contacts add constraint contacts_company_fk
  foreign key (organization_id, company_id)
  references public.crm_companies (organization_id, id)
  on delete set null (company_id);
create index if not exists idx_contacts_company
  on public.contacts (organization_id, company_id) where company_id is not null;
```

O `add constraint` entra com a guarda de idempotência usual do apêndice, **`NOT VALID`** e validado à parte (como a 0245), para o `update.sh` de uma base grande não segurar lock em `contacts`. `on delete set null (coluna)`
exige Postgres 15, que é o piso. A FK é composta porque a checagem de FK **não passa pela RLS**.

**RLS** em `crm_companies`: `select` para membro da organização; `insert` e `update` para `agent`+;
`delete` para `manager`+; políticas restritivas `support_write_*`, escritas à mão para a tabela nova
(modelo na migration 0239). Sem acesso para `anon`.

**Gatilhos:** `updated_at`; a anonimização do contato zera `company_id` (Q1) e, a partir da `0248`, as colunas de endereço. O aviso de revisão (Q7)
entra no segundo PR. `fn_mesclar_contatos` ganha a herança da Q2. Nenhum gatilho faz HTTP.

**Aviso de revisão (Q7):** o gatilho pendura no estado `is_anonymized`, como os que já existem, e assim
cobre a cascata e a rota direta. Quando o contato anonimizado tinha empresa, ele insere em
`agent_inbox_items` um item `kind = 'company_data_review'`, `ref_kind = 'company'`, `ref_id` = a
empresa, com texto que **não** repete dado da pessoa: "Um contato anonimizado estava ligado a esta
empresa. Um gestor deve conferir se nome, telefone, e-mail ou observações dela são da pessoa." Um item
aberto por empresa. Nada na empresa é apagado automaticamente. O `kind` novo entra no CHECK (no bloco
único do baseline), em `InboxKind` e nos textos de `lib/ai/agent-inbox-copy.ts`. A Central é lida por
`agent`+, então o `agent` também vê o aviso.

**Destino do aviso:** sem entrada no catálogo de `lib/ai/inbox-destino.ts`, o aviso não leva a lugar
nenhum. `REFERENCIAS_DE_AVISO` ganha `company` (tabela `crm_companies`, papel `manager`, rótulo
"Revisar empresa", destino `/app/companies/[id]`) e `POLITICAS_DE_AVISO` ganha `company_data_review`
com `refs: ["company"]`. O `manager` abre a empresa; o `agent` recebe a orientação de pedir ao gestor.

**Quando entra:** no segundo PR, junto da página da empresa, para o aviso não chegar antes da tela.
Limitação declarada: um contato anonimizado entre os dois merges é desvinculado (Q1) sem abrir aviso.
Nesse intervalo não há tela para vincular, só a API.

**Contatos mesclados:** o absorvido continua na tabela, com `is_merged_into` e o `company_id` que
tinha. Lista, contagem, página da empresa e a contagem do audit de exclusão filtram
`is_merged_into is null`.

**Zona de perigo (Q3):** `crm_companies` entra em `RAIZES_DO_APAGAMENTO`, depois de `contacts`.

**Exportação LGPD:** `export-collector.ts` passa a trazer a empresa vinculada ao titular (nome, razão
social e CNPJ).

**Endereço e inscrições (RF-7, RF-8, Q8):** colunas, e não `jsonb`, para filtrar por cidade e estado e
validar cada parte. Todas anuláveis, sem índice nesta versão. Os nomes são genéricos, sem termo de país
ou de sistema de terceiros. O CEP e as inscrições são texto: o produto é genérico, então o banco não
impõe formato brasileiro. O limite de tamanho fica no schema Zod, não no banco, e é um por campo (valor acima dele → 422, sem gravar nada). O mesmo
conjunto de sete colunas de endereço vale para empresa e contato; as inscrições são só da empresa. Em todos, texto com `trim`,
vazio vale como `null` e `null` no `PATCH` limpa o valor, como nos demais campos da empresa.

| Coluna | Limite | Por quê |
|---|---|---|
| `postal_code` | 20 | cabe com e sem máscara e em códigos postais de outros países |
| `street` | 200 | o mesmo teto do nome da empresa |
| `street_number` | 20 | "S/N", "1200-B", "Km 14" |
| `address_complement` | 100 | "Sala 3, bloco B, 2º andar" |
| `district` | 100 | |
| `city` | 100 | |
| `state` | 100 | sigla ou nome por extenso; sem fixar em 2 para não travar quem digita o nome |
| `state_registration` | 40 | o mesmo teto do telefone; o formato varia por estado, então é texto livre |
| `municipal_registration` | 40 | idem |

- **Anonimização:** o **gatilho do contato é o único lugar** que zera o endereço (CA-7). A `0248` o redefine
  (`create or replace`), na mesma função que já desfaz o vínculo com a empresa, para nenhum caminho paralelo esquecer uma
  coluna. A spec **não** cita o `redact-cascade` como segundo ponto; a T9 só confirma que a anonimização passa pelo gatilho.
- **Juntar duplicados (Q9, decidida em 2026-12-01):** `fn_mesclar_contatos` herda o endereço do absorvido só se o
  principal não tiver nenhuma parte de endereço.
- **Exportação LGPD:** `export-collector.ts` passa a trazer o endereço do contato e, na empresa vinculada,
  o endereço e as inscrições.
- **Empresário individual (Q7):** o aviso de revisão também vale para o endereço e as inscrições da
  empresa, que podem ser da pessoa anonimizada. O texto do aviso continua sem repetir dado da pessoa;
  só passa a citar "endereço e inscrições" entre o que o gestor confere.

**CNPJ em texto claro** (diferente do CPF): é dado cadastral público e precisa de busca. Em empresário
individual há uma pessoa por trás do CNPJ: por isso a Q1.

### 2.3 Validação do CNPJ
`lib/schemas/cnpj.ts`, função pura: normaliza (tira pontuação, maiúsculas), exige 12 caracteres
alfanuméricos + 2 dígitos, recusa sequência de um só caractere repetido e confere os dois dígitos pelo
módulo 11, em que cada caractere vale `código ASCII − 48`. É a regra do CNPJ alfanumérico, que preserva
o resultado dos numéricos. **Conferida na T1** na publicação "CNPJ alfanumérico — Perguntas e respostas" da Receita Federal
(pergunta 14): 12 posições com 0-9 e A-Z, valor `ASCII − 48`, módulo 11, exemplo `12.ABC.345/01DE-35`. A publicação não diz
o que fazer com resto 0 ou 1; vale a regra numérica (dígito 0), pois os dígitos dos CNPJs existentes continuam válidos. Grava normalizado; a tela formata.

### 2.4 API
| Rota | Papel | Notas |
|---|---|---|
| `GET /api/v1/companies?search=&cursor=&limit=` | `viewer`+ | Cursor opaco; traz a contagem de contatos |
| `POST /api/v1/companies` | `agent`+ | `Idempotency-Key`; CNPJ repetido → 409 `company_cnpj_taken`, dizendo qual empresa o usa |
| `GET /api/v1/companies/[id]` | `viewer`+ | Empresa, contatos e negócios dos contatos (até 200 de cada; `has_more_contacts` e `has_more_leads` avisam quando há mais) |
| `PATCH /api/v1/companies/[id]` | `agent`+ | |
| `DELETE /api/v1/companies/[id]` | `manager`+ | Contatos ficam, sem empresa |
| `POST` e `PATCH` de contatos | como hoje | Aceitam `company_id` (nulo desvincula); de outra organização → 422. Aceitam as sete partes de endereço; `null` limpa a parte |

`POST` e `PATCH` de empresas aceitam também as sete partes de endereço e as duas inscrições, com `null` para limpar. `SELECT_COLS` do handler de contatos, os tipos e as respostas de leitura passam a trazer as colunas novas.

Todas com **client de sessão** (a RLS vale) e `organization_id` do cookie, nunca do corpo; `ok()`/`fail()`,
Zod, `requireSupportWrite()` em toda rota de escrita, e audit `company.created`, `company.updated`, `company.deleted` (com a contagem de contatos
desvinculados). O vínculo é auditado pelo `contact.updated` que já existe.

### 2.5 Telas
- `/app/companies`: lista com busca, contagem de contatos e "Nova empresa".
- `/app/companies/[id]`: dados, contatos e negócios.
- Bloco "Endereço" (e, na empresa, "Inscrições") nos diálogos e nas páginas de empresa e de contato, recolhido quando vazio.
- Contato: campo "Empresa" nos diálogos de novo e editar, com busca e "cadastrar"; link na página do contato.
- Textos com `useT` e entrada em `lib/i18n/dicionario.ts`.

Os contatos e negócios da página da empresa são lidos com o client de sessão, então seguem as mesmas
regras de visibilidade das telas de contatos e do funil, inclusive o que a #67 vier a restringir. Logo,
a página não mostra a mesma coisa a todos: o `manager` vê os negócios de todos os contatos; o `agent`
vê só os que `fn_can_view_lead` permite.

### Alternativas recusadas
| Alternativa | Por que não |
|---|---|
| `company_name text` no contato | String que deveria ser FK (anti-pattern 1): nomes divergem e não há página da empresa |
| Tabela contato↔empresa (N:N) | Fora do escopo decidido (uma empresa por contato) |
| `company_id` também no lead | Duplica o vínculo sem fonte declarada |
| Empresa como `custom_fields` | `jsonb` sem FK nem unicidade de CNPJ |

## 3. Rastreabilidade
| Requisito | Onde |
|---|---|
| RF-1, RF-5 | §2.2, §2.3, §2.4 |
| RF-2, RF-3 | §2.1, §2.2 |
| RF-4 | §2.5 |
| RF-7, RF-8 | §2.2 (colunas, anonimização, mescla, LGPD), §2.4, §2.5 |
| RF-6, RNF-1 | §2.2 (RLS, FK composta), §2.4 |
| RNF-2 | §2.2 (`on delete set null`) |

## 4. Living System Checklist (`docs/doctrine/sistema-vivo.md`)
- **Entrada e saída:** entra pelo cadastro e pelo vínculo no contato; sai na página da empresa (contatos e negócios).
- **Emite atividade/log:** `company.*` em `api_audit_log`.
- **Aparece na tela:** `/app/companies`, `/app/companies/[id]`, página do contato.
- **Porta na navegação:** item em `lib/navigation/catalogo.ts`, grupo `crm`.
- **Anti-morte:** a lista mostra a contagem de contatos, então empresa sem ninguém fica visível.
- **Laço de retorno:** vínculo errado se corrige trocando ou removendo a empresa no contato; CNPJ repetido devolve qual empresa já o usa.
- **Mapa vivo:** `docs/architecture/` ganha o mapa ou o nó, com contato → empresa → negócios.

## 5. Riscos
| Risco | Mitigação |
|---|---|
| Empresa duplicada sem CNPJ (nome escrito diferente) | A busca aparece antes do "cadastrar". Juntar empresas fica fora desta versão |
| Colisão do nome "empresa" com a organização | Q6 |
| Contato anonimizado manter o vínculo | Q1, com invariante |
| Contato absorvido aparecer na empresa | Filtro `is_merged_into is null` (§2.2), com prova |
| Dado de empresário individual ficar no cadastro da empresa | Aviso de revisão na Central (Q7); a limpeza é decisão de quem revisa |
| Leituras de contato com lista fixa de colunas ignorarem `company_id` | `SELECT_COLS` do handler e os tipos entram na T3 |
| Endereço de empresário individual ficar na empresa depois da anonimização da pessoa | Aviso da Q7, que passa a citar endereço e inscrições |
| Dois endereços misturados ao juntar contatos | Regra da Q9: tudo ou nada |
| `viewer` alterar `contacts.company_id` direto no banco | Limitação que já vale para o `update` do contato inteiro (só por organização); não é resolvida aqui |
