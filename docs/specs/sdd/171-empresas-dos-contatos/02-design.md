# 02 — Design

**Verificado em:** `f1ac145d4` · **Comando:** `git rev-parse --short HEAD`

## 1. O que existe hoje (verificado por leitura)
| Peça | Onde | Observação |
|---|---|---|
| `contacts` | `supabase/baseline.sql` (tabela) | Sem coluna de empresa. CPF cifrado + hash. Únicos parciais por organização (`uniq_contacts_org_*`) |
| `crm_leads` | idem | `contact_id` **anulável**; sem coluna de empresa |
| RLS de `contacts` e `crm_leads` | `tenant_isolation_*` | Só organização; não separa papel |
| Papel na API de contatos | `app/api/v1/contacts/route.ts`, `app/api/v1/contacts/[id]/route.ts` | `requireRole("agent")` para escrever |
| Escrita por papel no banco | apêndice do baseline (ex.: políticas `conversation_notes_*`) | `fn_user_org_ids` + `fn_role_at_least` por comando |
| Sessão de suporte somente leitura | políticas restritivas `support_write_*` + `fn_support_write_allowed` | Tabela nova com escrita precisa delas |
| Juntar duplicados | `fn_mesclar_contatos` (última definição no baseline) | Reponta toda FK **para** `contacts`; coluna nova **do** contato não é herdada sozinha |
| Anonimização | `app/api/v1/lgpd/anonymize/route.ts`, `lib/lgpd/redact-cascade.ts`, gatilhos `trg_contacts_anonimizado_*` | Vínculo novo precisa entrar aqui |
| CNPJ da organização | `lib/schemas/settings.ts` | Texto livre; não encontrei validador de CNPJ no repo |
| Navegação | `lib/navigation/catalogo.ts` | "Contatos" no grupo `crm` |

**NÃO VERIFICADO (T0):** o que `apagarDadosOperacionaisDaOrganizacao` apaga por baixo; o que
`lib/lgpd/export-collector.ts` precisa para incluir a empresa; que invariantes de varredura reprovam
tabela nova.

## 2. Decisão de design

### 2.1 O vínculo mora só no contato
`contacts.company_id`. O negócio já pertence a um contato, então a empresa de um lead é **calculada**
(doutrina DIRC), não copiada. Consequências declaradas: lead sem contato não pertence a empresa; se a
pessoa troca de empresa, os negócios antigos passam a aparecer na empresa nova.

### 2.2 Banco
Migration `<ts>_0245_empresas_dos_contatos.sql` (número a confirmar na hora), apêndice no
`baseline.sql` e linha no `MANIFEST.md`.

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
  created_by_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index if not exists uniq_crm_companies_org_cnpj
  on public.crm_companies (organization_id, cnpj) where cnpj is not null;

alter table public.contacts add column if not exists company_id uuid;
-- FK composta: o banco recusa contato apontando para empresa de OUTRA organização.
alter table public.contacts add constraint contacts_company_fk
  foreign key (organization_id, company_id)
  references public.crm_companies (organization_id, id)
  on delete set null (company_id);
create index if not exists idx_contacts_company
  on public.contacts (organization_id, company_id) where company_id is not null;
```

O `add constraint` entra com a guarda de idempotência usual do apêndice. `on delete set null (coluna)`
exige Postgres 15, que é o piso. A FK é composta porque a checagem de FK **não passa pela RLS**.

**RLS** em `crm_companies`: `select` para membro da organização; `insert` e `update` para `agent`+;
`delete` para `manager`+; políticas restritivas `support_write_*`. Sem acesso para `anon`.

**Gatilhos:** `updated_at`; a anonimização do contato zera `company_id` (Q1). `fn_mesclar_contatos`
ganha a herança da Q2. Nenhum gatilho faz HTTP.

**CNPJ em texto claro** (diferente do CPF): é dado cadastral público e precisa de busca. Em empresário
individual há uma pessoa por trás do CNPJ: por isso a Q1.

### 2.3 Validação do CNPJ
`lib/schemas/cnpj.ts`, função pura: normaliza (tira pontuação, maiúsculas), exige 12 caracteres
alfanuméricos + 2 dígitos, recusa sequência de um só caractere repetido e confere os dois dígitos pelo
módulo 11, em que cada caractere vale `código ASCII − 48`. É a regra do CNPJ alfanumérico, que preserva
o resultado dos numéricos. **A T1 confere a regra na publicação oficial da Receita Federal** antes de
fixar os casos de teste. Grava normalizado; a tela formata.

### 2.4 API
| Rota | Papel | Notas |
|---|---|---|
| `GET /api/v1/companies?search=&cursor=&limit=` | `viewer`+ | Cursor opaco; traz a contagem de contatos |
| `POST /api/v1/companies` | `agent`+ | `Idempotency-Key`; CNPJ repetido → 409 `company_cnpj_taken`, dizendo qual empresa o usa |
| `GET /api/v1/companies/[id]` | `viewer`+ | Empresa, contatos e negócios dos contatos |
| `PATCH /api/v1/companies/[id]` | `agent`+ | |
| `DELETE /api/v1/companies/[id]` | `manager`+ | Contatos ficam, sem empresa |
| `POST` e `PATCH` de contatos | como hoje | Aceitam `company_id` (nulo desvincula); de outra organização → 422 |

Todas com **client de sessão** (a RLS vale) e `organization_id` do cookie, nunca do corpo; `ok()`/`fail()`,
Zod, e audit `company.created`, `company.updated`, `company.deleted` (com a contagem de contatos
desvinculados). O vínculo é auditado pelo `contact.updated` que já existe.

### 2.5 Telas
- `/app/companies`: lista com busca, contagem de contatos e "Nova empresa".
- `/app/companies/[id]`: dados, contatos e negócios.
- Contato: campo "Empresa" nos diálogos de novo e editar, com busca e "cadastrar"; link na página do contato.
- Textos com `useT` e entrada em `lib/i18n/dicionario.ts`.

Os contatos e negócios da página da empresa são lidos com o client de sessão, então seguem as mesmas
regras de visibilidade das telas de contatos e do funil, inclusive o que a #67 vier a restringir.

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
| Contato absorvido ou anonimizado manter o vínculo | Q1 e Q2, com invariante |
| Leituras de contato com lista fixa de colunas ignorarem `company_id` | `SELECT_COLS` do handler e os tipos entram na T3 |
| `viewer` alterar `contacts.company_id` direto no banco | Limitação que já vale para o contato inteiro (RLS só por organização); não é resolvida aqui |
