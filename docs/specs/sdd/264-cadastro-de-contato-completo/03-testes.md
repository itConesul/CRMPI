# 03 — Testes

Regra: teste que falha primeiro, depois o código. Schema se prova com `pnpm test:db` (único gate que exercita o `baseline.sql` que o
self-hoster aplica); tela se prova dirigindo o browser (doutrina de QA Visual). `pnpm gov:verify` **não** cobre `test:db` nem `test:e2e`.

## 1. Critério → prova

| CA | Prova | Onde | PR |
|---|---|---|---|
| CA-1 | e2e pela tela: contato com 2 empresas; abrir cada ficha de empresa; abrir a ficha do contato | `tests/e2e/contato-varias-empresas.spec.ts` | P5 |
| CA-2 | invariante (2 organizações): `insert` de vínculo/telefone com contato da org A e empresa da org B → violação de FK `23503`, **sem passar por rota** | `tests/invariants/contato-completo-isolamento.test.ts` | P3, P4 |
| CA-3 | invariante: 2º principal viola `uniq_contact_companies_principal`; deletar o principal promove o mais antigo | `tests/invariants/contato-empresas-principal.test.ts` | P4 |
| CA-4 | invariante: banco com contato `company_id` preenchido; aplicar o baseline **duas vezes** (install e update); 1 vínculo, principal, `company_id` igual | `tests/invariants/contato-empresas-backfill.test.ts` | P4 |
| CA-5 | invariante: `fn_mesclar_contatos` com A(X) e B(X,Y) | `tests/invariants/contato-empresas-mescla.test.ts` | P4 |
| CA-6 | invariante: anonimizar contato com 3 empresas: 0 vínculos, 3 avisos `company_data_review`, texto sem dado da pessoa; pelos **dois** caminhos (`fn_lgpd_anonymize_contact` e cascata) | `tests/invariants/contato-empresas-anonimizacao.test.ts` | P4 |
| CA-7 | invariante + unit: `fn_upsert_wa_contact` com o número de um extra cria **outro** contato; varredura de AST: nenhum módulo de envio (`lib/channels`, `lib/agent-engine`, `workers/`) importa `contact_phones` | `tests/invariants/contato-telefones-ingestao.test.ts`, `tests/unit/telefone-extra-nao-comunica.test.ts` | P3 |
| CA-8 | invariante: `fn_contact_set_primary_phone` recusa com conversa/`waha_lid`; sem conversa, troca atômica (antigo→extra, novo→`phone_number`) e o índice único de `phone_number` não é violado no meio | `tests/invariants/contato-telefone-principal.test.ts` | P3 |
| CA-9 | invariante: mescla soma extras, absorve o principal diferente como extra, respeita o limite de 10 | `tests/invariants/contato-telefones-mescla.test.ts` | P3 |
| CA-10 | unit (handler) + e2e: busca por número de extra | `app/api/v1/contacts/busca-telefone-extra.test.ts`, `tests/e2e/contato-varios-telefones.spec.ts` | P3 |
| CA-11 | invariante: anonimizar apaga extras; unit do coletor LGPD lista principal e extras | `tests/invariants/contato-telefones-anonimizacao.test.ts`, `lib/lgpd/export-collector.test.ts` | P3 |
| CA-12 | **invariante em banco do `baseline.sql` sem nenhuma RPC manual**: criar contato com CPF grava `cpf_encrypted` e `cpf_hash`; unit: cifra/decifra ida e volta, nonce diferente a cada chamada, adulterar 1 byte falha na tag; e2e: `manager` revela com motivo, `agent` não; `api_audit_log` ganha `contact.cpf_revealed` e `contact.cpf_reveal_denied` | `tests/invariants/contato-cpf-grava.test.ts`, `lib/contacts/cpf.test.ts`, `tests/e2e/contato-cpf.spec.ts` | P2 |
| CA-13 | unit + e2e: CPF de outro contato → `409 cpf_in_use`; corrida de dois `POST` simultâneos → um 201 e um 409, nunca 500 | `app/api/v1/contacts/cpf-repetido.test.ts`, `tests/e2e/contato-cpf.spec.ts` | P2 |
| CA-14 | unit da matriz papel × ação (as 4 colunas da tabela do design §2.3); o audit **não contém** o CPF em claro (busca por regex de 11 dígitos no JSON do evento) | `lib/contacts/cpf-papeis.test.ts` | P2 |
| CA-15 | unit do Zod: `2026-02-31`, futura, `1899-12-31`, `abc` → 400; e2e: a ficha mostra a idade | `lib/schemas/contacts.test.ts`, `tests/e2e/contato-nascimento.spec.ts` | P1 |
| CA-16 | unit: snapshot de chaves de resposta de `GET /contacts` e `GET /contacts/{id}` **não contém** `cpf_hash` nem CPF; MCP: `crm_get_contact` só `cpf_available`/`cpf_masked` | `app/api/v1/contacts/sem-cpf-na-resposta.test.ts`, `lib/mcp/tools/contacts.test.ts` | P2 |
| CA-17 | unit do importador + e2e pela tela com CSV de 3 linhas | `app/api/v1/contacts/import/colunas-novas.test.ts`, `tests/e2e/contatos-importacao.spec.ts` | P6 |
| CA-18 | invariante de isolamento **mais** teste de API (token da org A lendo/escrevendo recurso da org B → 404) e de MCP | `tests/invariants/contato-completo-isolamento.test.ts` | P3, P4 |
| CA-19 | **job de compatibilidade**: sobe a imagem da release anterior contra o banco migrado e roda criar, editar (inclui `company_id`) e listar contato | `tests/e2e/compat-imagem-anterior.spec.ts` (ou o equivalente em `pnpm test:shell`, a decidir na T0 do P4) | P4 |

## 2. Invariantes de vocabulário e de catálogo
- `tests/invariants/vocabulario-banco-x-typescript.test.ts` ganha `contact_companies.papel` e `contact_phones.kind` (constantes TypeScript compartilhadas; a API e a tela leem as mesmas).
- `tests/invariants/hardening-definer-varredura.test.ts` (já existente) cobre as funções `security definer` novas: `fn_contact_set_primary_phone`, `fn_contact_set_primary_company`, gatilhos. As **duas** origens de `EXECUTE` revogadas.
- `tests/unit/mcp-toda-ferramenta-classificada.test.ts` e a varredura de visibilidade seguem verdes com os campos novos.
- `tests/unit/baseline-no-piso-do-postgres.test.ts` segue verde (pg15).
- `lib/audit/actions.ts`: o teste que lista as ações conhecidas cobre as novas.

## 3. Isolamento entre organizações (obrigatório, `tests/invariants/contato-completo-isolamento.test.ts`)
Cria 2 organizações, cada uma com contato e empresa, e prova **no banco**, sem rota:
1. vínculo cruzado (contato A × empresa B, e o inverso) → `23503`;
2. telefone extra com `contact_id` de outra organização → `23503`;
3. como membro de A (`authenticated`, claims de A), `select` em `contact_phones` e `contact_companies` não devolve linha de B; `insert` em B é recusado por RLS;
4. como `viewer`, `insert/update/delete` são recusados; como `agent`, `insert/update/delete` passam (delete de empresa continua `manager`+);
5. `anon` não tem `select` nem `execute` nas funções novas.

## 4. Prova pela tela (QA Visual com recursos reais)
Ambiente: banco fresco do `baseline.sql` (pg15) + `scripts/bootstrap-owner.ts`, `next build` + `next start`, **sem** `RESEND_API_KEY`, com
`CPF_ENCRYPTION_KEY` como o `install.sh` a gera. Um leigo, logado com conta de teste, **dirige o browser** (Playwright) e faz:

| Jornada | Passos | Prioridade |
|---|---|---|
| J-C1 | Novo contato com 2 telefones, escolhendo o **segundo** como principal; CPF; nascimento; 2 empresas. Salvar. Abrir a ficha: tudo aparece, principal marcado | P0 |
| J-C2 | Na ficha: adicionar telefone, mudar tipo, remover; "Tornar principal" num contato **com** conversa (botão desabilitado com a razão) e **sem** conversa (troca) | P0 |
| J-C3 | Ficha: **Mostrar CPF** como `agent` (não aparece o botão) e como `manager` (pede motivo; mostra; some em 30 s); conferir a linha no audit | P0 |
| J-C4 | Digitar o CPF de outro contato: mensagem "Já existe este CPF" e a ação de mesclar | P0 |
| J-C5 | Ficha da empresa: aparecem os 2 contatos com o papel; vincular um terceiro pela própria ficha | P1 |
| J-C6 | Importar CSV com as colunas novas; ler o relatório de avisos | P1 |
| J-C7 | Mesclar dois contatos e conferir o que se somou | P1 |
| J-C8 | Anonimizar contato com 2 empresas e ver os 2 avisos na Central | P2 |

Medidas de front-end por ferramenta (`getBoundingClientRect`/`getComputedStyle`), não a olho: o diálogo de criação com 11 telefones cabe em 360 px de largura sem rolagem horizontal; o botão
"Mostrar" tem alvo ≥ 44 px no mobile. Evidência em `.superpowers/evidence/`. Atualizar `docs/testing/user-journey-map.md` com J-C1..J-C8.

## 5. Gates do CI
`verify`, `invariants`, `build-and-size`, `e2e`, `imagens-ok`. Cada spec e2e nova **entra em `SPECS_PARTE_*`** de `.github/workflows/e2e.yml`
(`tests/unit/e2e-cobertura-completa.test.ts` reprova a que ficar de fora). `pnpm test:db` roda **local** antes de abrir cada PR de schema.
`pnpm release:conferir` com o fragmento.
