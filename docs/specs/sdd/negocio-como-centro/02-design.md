# 02 — Design

## O que existe hoje (lido em `supabase/baseline.sql` e no código; nada foi executado)
| Peça | Onde | Estado |
|---|---|---|
| Negócio | `crm_leads` | Só `contact_id` (opcional, `on delete set null`). Sem `company_id`. Tem `unique (id, organization_id)` (`crm_leads_id_org_key`). |
| Empresa | `crm_companies` | Com `unique (organization_id, id)` e `unique (organization_id, cnpj)` parcial. RLS por papel (`crm_companies_select/insert/update/delete`). |
| Empresa do contato | `contacts.company_id` | FK composta `contacts_company_fk ... on delete set null (company_id)`. Um gatilho zera `company_id` ao anonimizar o contato. |
| Vínculos do negócio | `crm_lead_links` | `target_kind` com `CHECK` fixo (`order`, `conversation`, `message`, `appointment`, `contact`, `lead`, `external`). **Não aceita `company`.** `target_id` é `uuid` sem FK. |
| Participantes | — | **Não existe tabela.** |
| Identidade | `pipelines.settings.identity_resolution.fields_in_priority_order = [cpf, phone_e164, email]` | Existe só como DEFAULT da coluna no baseline. **Nenhum código em `lib/` ou `app/` o lê** (grep `identity_resolution`: zero). A resolução por identidade, hoje, é feita ponto a ponto (`contacts/_handler.ts`, `fn_upsert_wa_contact`). |
| Dado de identidade | `contacts` | `cpf_hash` (com chave; `CpfChaveInvalidaError` sem ela), `phone_number` com CHECK E.164, `email_normalized` gerada. |
| Visibilidade | `fn_can_view_lead(p_org, p_owner, p_pipeline)` | Há também a sobrecarga antiga de 2 argumentos (a pendência `sobrecarga_antiga_de_fn_can_view_lead`). Políticas `crm_leads_select/insert/update/delete`. |
| Idempotência da captura | `uniq_crm_leads_org_source_external (organization_id, source, external_id) where external_id is not null` | É a idempotência do MESMO evento externo reenviado, não deduplicação por pessoa. Mantém-se. |
| Cadastro | `POST /api/v1/leads` (`app/api/v1/leads/_handler.ts`), `createLeadSchema` (`lib/schemas/leads.ts`) | Aceita só `contact_id`. |
| Captura | `lib/webhooks/captacao.ts`, `webhook_lead_captures`, `GET /api/v1/lead-captures` | A rota é só de leitura. |
| RD Station | — | **Nenhuma integração no repositório** (a única menção é um deck de apresentação). |

## O que muda

### Schema (tripla completa: migration + apêndice idempotente no baseline antes da varredura anon + MANIFEST)
1. `crm_leads.company_id uuid` nullable, FK composta `crm_leads_company_fk (organization_id, company_id)` → `crm_companies (organization_id, id)` `on delete set null (company_id)`, criada `not valid` e validada à parte (molde do `contacts_company_fk`). Índice parcial `(organization_id, company_id) where company_id is not null`.
2. `crm_lead_participants`: `id`, `organization_id` (FK `organizations` cascade), `lead_id`, `contact_id`, `role text` (vocabulário aberto, `check (role is null or length(btrim(role)) between 1 and 60)`, sem CHECK de lista), `created_at`, `created_by_user_id`. FKs compostas `(lead_id, organization_id)` → `crm_leads (id, organization_id)` `on delete cascade` e `(organization_id, contact_id)` → `contacts`. `unique (lead_id, contact_id)`. **A pessoa principal não vira participante**: fica em `crm_leads.contact_id`; participante é "além dela" (um `check`/gatilho recusa o principal como participante).
   - ⚠️ **Não verificado:** `contacts` precisa de `unique (organization_id, id)` para a FK composta. Se faltar, o apêndice cria o índice único, idempotente, ANTES da FK.
3. RLS de `crm_lead_participants`: `tenant_isolation_crm_lead_participants_all` mais política que exige `fn_can_view_lead` do negócio-pai (leitura) e a mesma regra de edição do negócio (escrita). Nenhum papel recebe `TRUNCATE` por engano; `revoke all ... from anon`.
4. **Backfill (D4):** no apêndice, `update crm_leads l set company_id = c.company_id from contacts c where l.contact_id = c.id and c.organization_id = l.organization_id and l.company_id is null and c.company_id is not null`. Re-aplicar é no-op. Sem gatilho de sincronia.
5. `fn_criar_negocio(...)` (D5): `security definer`, só `service_role`, **os DOIS revokes** (`from public, anon`). Recebe org, ator, e as formas pessoa/empresa/participantes já resolvidas pela rota; cria o que for novo e o negócio na mesma transação; devolve ids. O `organization_id` vem da rota, de fonte confiável, nunca do corpo.

### Resolução de identidade e de empresa (código)
- `lib/contatos/resolver-identidade.ts`: lê `fields_in_priority_order` do funil (com o default se faltar), tenta cada campo na ordem. CPF por `hashCpf`; telefone por `canonicalPhoneBR`; e-mail por `email_normalized`. Devolve `{ achou: id } | { varios: ids } | { fora_do_alcance } | { nada }`. Mais de um candidato nunca é escolhido sozinho (a tela mostra).
- `lib/empresas/resolver-empresa.ts`: CNPJ primeiro (índice único), depois nome normalizado; nome com mais de um achado é escolha do usuário.
- **`POST /api/v1/contacts/resolve`**, não `GET`: CPF em query string vazaria em log (doutrina). Respeita a visibilidade do contato (D6).

### API
- `POST /api/v1/leads` ganha `person: { contact_id } | { new: {...} }`, `company: { company_id } | { new: {...} }` e `participants: [{ contact_id, role? }]`, todos opcionais, com Zod. `contact_id` direto continua aceito (compatibilidade). Sempre cria negócio novo; `Idempotency-Key` valendo.
- `PATCH /api/v1/leads/[id]` aceita trocar `company_id`. `POST/DELETE /api/v1/leads/[id]/participants` para participantes.
- Audit: `lead.company_linked`, `lead.participant_added`, `lead.participant_removed` (+ as do negócio). Evento em `event_log` via `emit_event`.

### Captura (`lib/webhooks/captacao.ts`)
Cada captura cria negócio novo pela mesma `fn_criar_negocio`, com pessoa por identidade e empresa por CNPJ. O reenvio do mesmo evento (`external_id` igual) continua batendo no índice único e devolve o negócio existente.
- ⚠️ **Não verificado:** o ponto exato em que a captura cria o lead (candidatos: `app/api/v1/webhooks/in/[token]` e `lib/webhooks/captacao.ts`); a T3 começa lendo isso.

### Telas
- **Criação do negócio:** dois blocos, Pessoa e Empresa, cada um com "buscar existente" / "criar nova"; lista de participantes. Os quatro casos num fluxo só.
- **Detalhe do negócio:** pessoa, empresa e participantes, com ação explícita "vincular esta pessoa à empresa" (D3).
- **Ficha do contato e da empresa:** lista de negócios (abertos, ganhos, perdidos), lidos com o cliente de SESSÃO, então a RLS esconde os que o usuário não vê; a contagem é a dos visíveis.
- Porta de navegação: nenhuma tela nova de topo; as fichas já têm porta. Registrar no `registry` se surgir rota.

### Visibilidade (RNF-1)
- Nenhuma assinatura nem corpo de `fn_can_view_lead` muda (CA-7). A nova tabela e a nova coluna só ENCOLHEM o que se vê, nunca ampliam.
- **Pendências da spec 263:** esta spec não cria pendência nova. A tabela nasce com política por negócio (não "só por organização"), logo não entra no item `tabelas_filhas_de_contato`. Se a T1 mostrar que isso não se sustenta, a pendência é registrada em `lib/visibilidade/pendencias-ativacao.ts` e no `04-tarefas.md` da spec 263 no mesmo PR.

## Living System Checklist
| Pergunta | Resposta |
|---|---|
| Entrada e saída | Entrada: tela de cadastro, `POST /api/v1/leads`, captura por webhook. Saída: negócio com empresa/participantes nas fichas e no `event_log`. |
| Atividade/log | `api_audit_log` (`lead.company_linked`, `lead.participant_*`) e `event_log`. |
| Aparece na tela | Detalhe do negócio, ficha do contato, ficha da empresa. |
| Porta | As fichas existentes; cadastro pela porta atual de "novo negócio". |
| Anti-morte | `on delete set null (company_id)` não perde o negócio; participante some com o negócio; backfill idempotente. |
| Laço de retorno | Vínculo errado (empresa errada no negócio) aparece na ficha da empresa e se corrige com `PATCH`; resolução ambígua nunca escolhe sozinha; CA-8 garante que falha não deixa dado órfão. |
| Mapa vivo | `docs/architecture/crm-vivo.architecture.json`: nós `crm_lead_participants` e `fn_criar_negocio`, com pelo menos 2 arestas cada. |
| LGPD | Participação entra no `export-collector`; anonimização mantém a linha apontando para o contato anonimizado (D7). |

## Riscos
- O backfill (D4) muda o significado de "empresa do negócio" para os antigos: declarado na D4.
- `fn_criar_negocio` concentra a criação; um erro nela afeta todo cadastro. Mitigação: CA-8 e teste de sabotagem.
- Resolução por nome de empresa gera falso positivo (nomes parecidos): por isso nunca é automática.
