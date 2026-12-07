# 04 — Tarefas e divisão em PRs

Cada PR é pequeno, independente e deixa o repo verde. Só começa depois que o estado do `README.md` for `aprovada`. Todo PR de schema leva a
**tripla** (migration em `supabase/migrations/` + apêndice idempotente no `baseline.sql` **antes** do bloco "VARREDURA anon" + linha no `MANIFEST.md`),
funções novas com **os dois revokes** (`public` e `anon`), o teste de isolamento de `03-testes.md` §3, o fragmento `.changes/`
(`pnpm release:conferir`) e a prova pela tela quando toca UI. Antes de abrir cada PR: `git fetch origin && git merge origin/develop`.
O número de migration é o próximo livre **na hora de abrir** (a spec 263 disputa a mesma sequência).

**Princípio de ordem:** primeiro o que não tem schema e destrava valor (nascimento); depois o CPF, porque revelar exige consertar a
cifra; depois telefones (menor raio, modelo A); empresas por último no banco (a mais delicada: espelho, rollback e mescla); a importação fecha.

## Ordem de entrega

| PR | Conteúdo | Depende de | Schema | Efeito para quem já instalou | Fragmento |
|---|---|---|---|---|---|
| **P1 — Nascimento** | Zod com data real/não futura/≥1900; campo na criação e na ficha; idade calculada; audit antes/depois; provas de exportação/anonimização/mescla; MCP `crm_get_contact` ganha `birthdate`. | — | não | nenhum (campo novo na tela) | `capacidade_nova` |
| **P2 — CPF** | **T0 mede NV-1 e o legado (Q6).** Cifra AES-256-GCM no servidor com `CPF_ENCRYPTION_KEY`; hash vira HMAC; `cpf_hash` sai das respostas; máscara; `POST …/cpf/reveal` com motivo e audit (inclui negado); edição na ficha com matriz de papéis; `409 cpf_in_use` + corrida de `23505`; a tela oferece mesclar/pedir mesclagem; CPF entra na dedup da importação; `x-decrypt-purpose` mantido por compatibilidade. Corrige o `cpf_hash` do legado conforme a Q6. | P1 (só para a ficha) | só se a T0 achar legado (`cpf_hash_v` e/ou script) | **Se há CPF antigo**: `exige_acao` (re-hash). Sem legado: `capacidade_nova`. A chave já existe no `.env` | `capacidade_nova` ou `exige_acao` |
| **P3 — Telefones extras** | `uq_contacts_id_org`; `contact_phones` (FK composta, RLS, limite 10, recusa do principal); `fn_contact_set_primary_phone` (`primary_phone_locked`); rotas `…/phones`; mescla (extras + principal do absorvido); gatilho de anonimização; exportação LGPD; busca por extra; seção da ficha e da criação; MCP; varredura "nenhum módulo de envio lê `contact_phones`"; `lib/audit/actions.ts`. **Sem backfill** (Q1). | — | sim | nenhum até alguém cadastrar extra. **Muda a mescla (Q8)** | `capacidade_nova` |
| **P4 — Empresas N:N (banco e API)** | `contact_companies` (FK composta, índice de principal, gatilhos de principal), espelho `contacts.company_id`, atalho de escrita direta (NV-2), backfill, mescla, anonimização por empresa; rotas de vínculo e `GET /companies/{id}/contacts`; `company_id` mantido por compatibilidade; **job de compatibilidade com a imagem anterior** (CA-19). | P3 (só pela `uq_contacts_id_org`; se P4 sair antes, leva a chave) | sim | nenhuma ação; `company_id` continua igual ao principal | `capacidade_nova` |
| **P5 — Empresas (telas)** | Seção "Empresas" da ficha do contato, empresas na criação, lista de contatos com papel na ficha da empresa, mescla mostrando o que soma. | P4 | não | nenhum | `capacidade_nova` |
| **P6 — Importação** | `telefones_extras`, `empresas` (CNPJ ou nome; não cria empresa), relatório de avisos, modelo de CSV, CPF e nascimento de ponta a ponta. | P2, P3, P4 | não | nenhum | `capacidade_nova` |
| **P7 — Fechamento** | Mapa vivo `contatos-completo.architecture.json`, jornadas J-C1..J-C8 em `user-journey-map.md`, `docs/current-state.md`, nota na spec 171 (RF-2 substituído), `AGENTS.md` se a doutrina de CPF mudou. | P1–P6 | não | nenhum | `nada_mudou` |

P1 e P3 são independentes entre si e podem ir em paralelo (branches separadas). P2 não depende de P3/P4. P4 não depende de P2.

## Tarefas por PR (teste que falha primeiro, depois o código)

### P1 — Nascimento
| # | Tarefa | Cobre |
|---|---|---|
| 1.1 | Teste do Zod (datas inexistentes, futura, antiga) e função pura de idade com o fuso da organização | CA-15 |
| 1.2 | `lib/contacts/nascimento.ts`; Zod em `contactCreateSchema`; mensagem em `dicionario.ts` | RF-19 |
| 1.3 | Campo na criação e na ficha; idade exibida; `birthdate` na lista de campos sensíveis do audit | RF-19, RF-20 |
| 1.4 | Testes de exportação LGPD, anonimização e mescla do nascimento (provar, não alterar) | RF-20 |
| 1.5 | `crm_get_contact` com `birthdate`; e2e J-C1 (parte do nascimento); fragmento | RF-22 |

### P2 — CPF
| # | Tarefa | Cobre |
|---|---|---|
| 2.0 | **T0:** num banco do `baseline.sql` descartável, criar contato com CPF pela rota e registrar o erro (NV-1); contar linhas com `cpf_hash` nos bancos do dono; colar a saída em `02-design.md` §1 | NV-1, Q6 |
| 2.1 | `lib/contacts/cpf.ts`: cifra/decifra AES-256-GCM, HMAC, máscara; testes (ida e volta, nonce, adulteração) | RF-14 |
| 2.2 | Troca do `encryptCpfSql` pela cifra no servidor em `_handler.ts` e `import/route.ts`; `cpf_hash` fora de `SELECT_COLS` | RF-14, CA-16 |
| 2.3 | Migration de legado **se a T0 achar** (`cpf_hash_v` + script de re-hash); tripla | Q6 |
| 2.4 | Matriz de papéis (`lib/contacts/cpf-papeis.ts`) e rotas: edição, `cpf/reveal`, caminho antigo; audit com as três ações; negado também audita | RF-15, RF-16, RF-18 |
| 2.5 | Colisão: `409 cpf_in_use`, corrida de `23505`, respeito à visibilidade do contato achado | RF-17 |
| 2.6 | Ficha: campo, máscara, diálogo de motivo, temporizador de 30 s; criação com validação; "Já existe este CPF" com mesclar/pedir | RF-15–17 |
| 2.7 | Mescla: "copiar o CPF do absorvido" como ato explícito | F8 |
| 2.8 | e2e J-C3 e J-C4; fragmento (`exige_acao` se houve legado) | CA-12–14 |

**Estado do P2 (PR `fix/cpf-cifrado-no-servidor`):** 2.0 a 2.8 feitas, com estes desvios do texto acima, todos por decisão registrada no PR:
- **2.3 não gerou migration.** A T0 mostrou que, num banco do `baseline.sql`, **nenhuma linha com CPF pode existir** (o CHECK recusa hash sem cifrado, e a RPC nunca existiu), então não há legado a corrigir em instalação nascida do kit. Só um banco onde alguém criou `encrypt_cpf` à mão teria linhas, e esse esquema **não está no repositório**: o re-hash é inviável (não há como decifrar) e o caminho que sobra é "pedir o CPF de novo". Fica sem código; a consulta de contagem e o texto de operação estão em `docs/runbooks/backup-da-vps.md` e no PR. A decisão **Q6** continua do dono, mas só importa se a contagem der maior que zero.
- **2.4 removeu o caminho `GET … x-decrypt-purpose`** em vez de mantê-lo por compatibilidade: ele nunca funcionou (chamava a RPC inexistente) e nenhuma tela ou cliente o usava. Revelar é só `POST …/cpf/reveal`.
- **2.4 acrescentou a ação de auditoria `contact.cpf_change_denied`** (tentativa negada de informar, trocar ou apagar), além das três da spec.
- **2.5 não gravou em `merge_queue`** o "pedir mesclagem" do `agent`: essa tabela não tem produtor nem consumidor (o próprio `MergeDialog` registra isso). O `agent` recebe o aviso com o link do outro contato e a orientação de pedir a um gerente; `manager`+ junta ali mesmo.
- **2.7** entrou como `copy_cpf_from_contact_id` em `POST /contacts/merge` (e uma caixa na confirmação do `MergeDialog`, desligada por padrão).

### P3 — Telefones extras
| # | Tarefa | Cobre |
|---|---|---|
| 3.1 | Migration + apêndice + MANIFEST: `uq_contacts_id_org`, `contact_phones`, RLS, gatilhos (recusa do principal, limite), `fn_contact_set_primary_phone`, **dois revokes** | RF-7, RF-8, RF-10 |
| 3.2 | Invariantes: isolamento (§3 de `03-testes.md`), principal, ingestão não muda, extras não comunicam | CA-2, CA-7, CA-8, CA-18 |
| 3.3 | `lib/contacts/telefones.ts` (normalização e variantes) e rotas `…/phones`, `make-primary`; audit | RF-7, RF-10 |
| 3.4 | Mescla (`create or replace fn_mesclar_contatos`) com os extras e o principal absorvido; teste | RF-11, CA-9 |
| 3.5 | Gatilho de anonimização e exportação LGPD | RF-13, CA-11 |
| 3.6 | Busca por extra (REST e MCP) | RF-12, CA-10 |
| 3.7 | Varredura: nenhum módulo de envio importa `contact_phones` (NV-6) | RF-9 |
| 3.8 | UI: criação (radio de principal) e ficha; e2e J-C1, J-C2; fragmento | RF-10 |

### P4 — Empresas (banco e API)
| # | Tarefa | Cobre |
|---|---|---|
| 4.0 | **T0:** medir NV-2 (`pg_trigger_depth()` no atalho) num banco descartável; decidir atalho ou plano B; medir NV-3 | NV-2, NV-3 |
| 4.1 | Migration + apêndice + MANIFEST: tabela, índices, gatilhos de principal, espelho, atalho, backfill, RLS, suporte somente-leitura, **dois revokes** | RF-1, RF-2 |
| 4.2 | Invariantes: isolamento, principal, backfill em install+update, compat | CA-2–4, CA-19 |
| 4.3 | `create or replace fn_mesclar_contatos` e gatilho de anonimização por empresa; testes | RF-3, RF-5 |
| 4.4 | Rotas de vínculo, `GET /companies/{id}/contacts`, `company_id` por compatibilidade; audit | RF-4, RF-6 |
| 4.5 | **Job de compatibilidade com a imagem anterior** (CA-19) | RNF-2 |
| 4.6 | Fragmento; `docs/specs/sdd/171-…/README.md` ganha a nota de que o RF-2 foi substituído | RF-1 |

### P5 — Empresas (telas)
| # | Tarefa | Cobre |
|---|---|---|
| 5.1 | Seção "Empresas" na ficha do contato (papel, principal, adicionar, remover) | RF-4 |
| 5.2 | Empresas na criação (várias, com papel; `CompanyPicker` existente) | RF-4 |
| 5.3 | Ficha da empresa: contatos com papel; adicionar contato | RF-4 |
| 5.4 | Tela de mesclagem mostra o que soma; e2e J-C5, J-C7, J-C8 | CA-1, CA-5, CA-6 |

### P6 — Importação
| # | Tarefa | Cobre |
|---|---|---|
| 6.1 | Parser: `telefones_extras` e `empresas` (CNPJ/nome), sem criar empresa | RF-23 |
| 6.2 | Relatório de avisos por linha; texto de ajuda e modelo de CSV | RF-23 |
| 6.3 | e2e J-C6 | CA-17 |

### P7 — Fechamento
Mapa vivo, jornadas, `current-state.md`, nota na #171, conferência de `AGENTS.md`.

## Definition of Done de cada PR (do `CLAUDE.md`)
`pnpm typecheck`, `pnpm lint`, `pnpm test:unit` (a suíte inteira, sem caminho), `pnpm test:db` local, e2e relevante verde no CI, RLS provada,
audit emitido, Zod em todo input, sem `console.log` (o `console.warn` do `encryptCpfSql` **sai** no P2), env nova em `.env.example` e
`lib/env.ts` (nenhuma é nova: `CPF_ENCRYPTION_KEY` já existe; **passa a ser validada** no `lib/env.ts`, com mensagem clara se faltar),
doc atualizada, migration tripla, prova pela tela, Living System respondido, fragmento em `.changes/`.
