# 03 — Testes e provas

## Matriz de aceite
| Critério | Prova | Tipo | Arquivo / comando | Evidência |
|---|---|---|---|---|
| CA-1 | Dois contatos com um negócio cada, ligados à mesma empresa: o `manager` vê na página os dois contatos e os dois negócios | e2e | `tests/e2e/empresas.spec.ts` | — |
| CA-1 | O `agent`, no modo `own_and_unassigned`, não vê na página da empresa o negócio de outro atendente | unit + invariante | `app/api/v1/companies/route.test.ts` (client de sessão) e `tests/invariants/empresas-isolamento-e-papel.test.ts` | — |
| CA-1 | Contato absorvido numa mesclagem não aparece nem conta na empresa | unit | `app/api/v1/companies/route.test.ts` | — |
| CA-1 | A lista, a busca (inclusive por nome com vírgula, aspas e `%`), o cursor e a página da empresa funcionam contra um PostgREST real | unit opcional (`POSTGREST_URL`) | `tests/unit/empresas-contra-postgrest-real.test.ts` | rodado em 2026-12-01 com PostgREST 12.2.12: 5 de 5 |
| CA-2 | Validador: numéricos e alfanuméricos válidos, dígito errado, repetidos, tamanho, pontuação e minúsculas | unit | `lib/schemas/cnpj.test.ts` | — |
| CA-2 | Rota: CNPJ inválido → 422; repetido → 409; ausente → 201 | unit | `app/api/v1/companies/route.test.ts` | — |
| CA-2 | O índice recusa CNPJ repetido na mesma organização e aceita em organizações diferentes | invariante | `tests/invariants/empresas-isolamento-e-papel.test.ts` | — |
| CA-3 | A organização B não lê empresa da A; contato da B apontando para ela é recusado pela FK | invariante | idem | — |
| CA-3 | `company_id` de outra organização na API → 422 | unit | testes das rotas de contatos | — |
| CA-4 | Apagar a empresa deixa contatos e negócios, com `company_id` nulo e `organization_id` intacto | invariante | `tests/invariants/empresas-isolamento-e-papel.test.ts` | — |
| CA-5 | Sob RLS: `viewer` não insere nem altera empresa; `agent` não apaga; `manager` apaga; suporte somente leitura não escreve | invariante | idem | — |
| CA-5 | As rotas negam por papel | unit | `app/api/v1/companies/route.test.ts` | — |
| CA-6 | Criar e editar empresa e contato com e sem endereço; `null` limpa uma parte; parte acima do limite de `02-design.md` §2.2 → 422 e nada gravado (um campo por tabela) | unit | `app/api/v1/companies/route.test.ts` e testes das rotas de contatos | — |
| CA-6 | O endereço aparece nas páginas e nos diálogos e fica recolhido quando vazio | e2e | `tests/e2e/empresas.spec.ts` | — |
| CA-7 | Anonimizar o contato zera **cada** coluna de endereço (uma asserção por coluna) | invariante | `tests/invariants/empresas-isolamento-e-papel.test.ts` (pelas duas funções reais de anonimização) | 7 colunas × cascata, mais a função da rota |
| CA-8 | As inscrições voltam como foram digitadas, inclusive com pontuação, e sem validação | unit | `app/api/v1/companies/route.test.ts` | — |
| Q9 | Mesclar: principal sem endereço herda o do absorvido; principal com endereço parcial mantém só o seu; dois absorvidos herdam um inteiro (o mais antigo); só espaços conta como vazio | invariante | `tests/invariants/empresas-isolamento-e-papel.test.ts` | 5 casos |
| LGPD | A exportação do titular traz o endereço do contato e, na empresa, endereço e inscrições | unit | teste de `lib/lgpd/export-collector.ts` | — |
| Q1 | Anonimizar o contato zera `company_id` | invariante | `tests/invariants/empresas-isolamento-e-papel.test.ts` | — |
| Q2 | Mesclar: o principal mantém a empresa dele; sem empresa, herda | invariante | `tests/invariants/juntar-contatos-duplicados.test.ts` (estender) | — |
| Q3 | Apagar dados operacionais remove as empresas da organização e não as de outra | unit | teste de `lib/settings/apagar-dados-operacionais.ts` (estender) | — |
| LGPD | A exportação do titular traz a empresa vinculada | unit | teste de `lib/lgpd/export-collector.ts` | — |
| Q7 | Anonimizar contato com empresa abre um item na Central, sem dado da pessoa; sem empresa, não abre; um item aberto por empresa | invariante | `tests/invariants/empresas-isolamento-e-papel.test.ts` | — |
| Q7 | O aviso tem destino: o `manager` recebe o link da empresa; o `agent`, a orientação de pedir ao gestor; empresa de outra organização ou apagada fica indisponível | unit | `lib/ai/inbox-destino.test.ts` (estender) | — |
| RF-6 | Sessão de suporte somente leitura é recusada nas rotas de escrita (`requireSupportWrite`) | unit | `app/api/v1/companies/route.test.ts` | — |

## Prova pela tela
**Executada no PR 3 (T7):** `tests/e2e/empresas.spec.ts` (J25 em `docs/testing/user-journey-map.md`) cobre o cadastro, o CNPJ repetido e inválido, a página com endereço e inscrições, o campo Empresa com cadastro na hora, os dois contatos e os dois negócios (CA-1), a anonimização com o aviso na Central e o papel (agent não exclui). Passou no CI em 2026-12-02 (`67cf2e1`, parte 3). Sabotagem da Q7: sem o gatilho da `0249` no baseline, falham 5 dos 6 casos do aviso; o sexto ("contato sem empresa não abre aviso") é o controle negativo e passa dos dois jeitos.

Ambiente fresco estilo VPS (`docs/testing/user-journey-map.md`), envs opcionais ausentes: cadastrar
empresa sem CNPJ e com endereço e inscrições, vincular dois contatos (um deles cadastrando a empresa pelo próprio diálogo), abrir a
página da empresa, tentar CNPJ repetido, e anonimizar um contato vinculado e chegar à empresa pelo aviso
da Central. Evidência em `.superpowers/evidence/` e jornada nova no mapa.

## Gates antes do PR de código
Conferidos no CI do PR 3 (#198, mesclado em 2026-12-02): `verify` (typecheck, lint, unitários) e `invariants` (`pnpm test:db`).
- [x] `pnpm typecheck`
- [x] `pnpm lint`
- [x] `pnpm test:unit` (no CI)
- [x] `pnpm test:db` (no CI)
- [x] `pnpm release:conferir` (fragmentos `capacidade_nova` em `.changes/`)

**O que não foi feito:** a "Prova pela tela" acima foi coberta pelo e2e no CI (J25); não houve passada manual em
instalação nova nem evidência guardada em `.superpowers/evidence/`.
