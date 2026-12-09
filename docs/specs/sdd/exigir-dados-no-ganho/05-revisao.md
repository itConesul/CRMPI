# 05 — Revisão e aprovação

**Estado:** `aprovada` (2026-12-08). Implementação em andamento, começando pelo G1.

## Pedido (dono do produto, 2026-12-08), resumido
Chave por organização que, ligada, exige no ganho os campos de faturamento do negócio e os dados do pagador; função pura única chamada por todo caminho; recusa
`422 won_requirements_missing`; automação/agente/webhook recusados abrem item na Central; diálogo que preenche e ganha num passo; webhook de saída para o `agents_law`.
Brief completo (itens 1–6) e as respostas 0–5 estão na conversa que originou esta spec; esta pasta os transcreve em `01-requisitos.md`.

## Decisões já dadas pelo dono (respostas 0–5)
| # | Decisão |
|---|---|
| R0 | Trabalhar sobre a `develop` atual; #266 (P2, CPF cifrado) e #265 (gatilhos de ganho/perda) já estão nela |
| R1 | Não há documento anterior; o brief é a fonte |
| R2 | Entra **depois** do P2; fluxo cifrado/mascarado/auditado; nada de CPF em claro em log, payload ou webhook |
| R3 | Exigir é **regra de servidor**; uma função pura; todos os caminhos; `422 won_requirements_missing`; automação/agente/webhook: não ganha, audita, abre item na Central para o responsável; teste de que nenhum caminho escapa |
| R4 | Pagador = empresa (se há) senão contato; diálogo preenche e ganha num passo; sem permissão: lista e a quem pedir |
| R5 | Só `admin` liga/desliga, com audit |

## Estado do P4 da spec 264 (pedido: "confira e me diga")
**Não existe na develop.** `contact_companies` e `contact_phones` têm zero ocorrências em `baseline.sql`; o P2 (#266, `5316c3f00`) está mergeado e `lib/contacts/cpf.ts`
existe. Só valem hoje a empresa 1:1 por `contacts.company_id` (spec 171) e o endereço de 0248. Esta spec **não é bloqueada** por isso.

## Perguntas em aberto (não inventei resposta)
| # | Pergunta | Recomendação | Bloqueia |
|---|---|---|---|
| **Q1** | **O portão do banco.** "Todo caminho" inclui quem escreve `stage_id` direto pela REST. A: só TypeScript (buraco da REST direta). B: regra duplicada em SQL. **C: selo** (a regra fica em TypeScript; o banco só recusa ganhar sem selo do servidor). Qual? | **C** | G3 |
| **Q2** | O campo **"Empresa (select)"** dos campos de faturamento é a **empresa emissora do seu grupo** (o exemplo "Montanes só BOLETO" sugere isso, e as opções vêm de configuração) — **não** a empresa-cliente do cadastro (`crm_companies`), que é o pagador. Confirma? | Sim, emissora | G2 |
| **Q3** | **"Valor total"** como campo `number` do funil **duplica** `crm_leads.value_cents` (DIRC). Usar `value_cents` como fonte e só exigi-lo, **sem** o campo `faturamento_valor_total`? | `value_cents` como fonte | G1 |
| **Q4** | A soma das parcelas é comparada ao valor total em **centavos inteiros**; "Valor total" em reais (ex.: `1.500,00`) é convertido sem float. Aceita? Se a Q3 for sim, a comparação é contra `value_cents`. | Sim | G1 |
| **Q5** | O pagador-empresa exige "**e-mail de cobrança**", mas `crm_companies` só tem `email`. Usar `email` como e-mail de cobrança, ou criar `billing_email`? | Usar `email` | G1 |
| **Q6** | Se o P4 (várias empresas por contato) entrar, **qual empresa paga**? Proposta: a empresa marcada como **principal** do vínculo; sem principal, o diálogo pede para escolher. | Principal | P4 |
| **Q7** | Sem `owner_user_id`, o item da Central vai para **todos os gerentes**? | Sim | G4 |
| **Q8** | **Importação** e **bulk** com etapa de ganho: recusa **por linha**, as demais seguem (e o relatório lista as faltas)? | Sim | G3 |
| **Q9** | A chave é só **desligável por admin**; desligar **não** remove os campos semeados (RF-7). Confirma? | Sim | G2 |

## Respostas do dono (2026-12-08)
| # | Resposta |
|---|---|
| Q1 | **C**: selo de verificação (a regra em TypeScript; o banco recusa ganhar sem selo do servidor) |
| Q2 | Sim: "Empresa" do faturamento é a empresa **emissora** do grupo |
| Q3 | Sim: `crm_leads.value_cents` é o valor total; **não** há campo `faturamento_valor_total` |
| Q4 a Q9 | Como recomendado: centavos inteiros; `crm_companies.email` como e-mail de cobrança; empresa **principal** paga se houver P4; item da Central a todos os gerentes sem responsável; recusa por linha em importação e `bulk`; desligar a chave não remove campos |

## Revisão do #290 pelo dono (2026-12-08): aprovada com 4 ajustes, incorporados
| # | Ajuste | Onde |
|---|---|---|
| 1 | O trigger do selo cobre **as três portas** (transição de `stage_id` para etapa de ganho, `status='won'` direto **e** o `INSERT` já em etapa de ganho. Listado em §1: **não há escritor de `status` na aplicação**, mas o trigger de fechamento só dispara em `UPDATE OF stage_id`, então a escrita direta é possível no banco | `02-design.md` §1 (2b), §2.1; `03-testes.md` CA-2c |
| 2 | O selo guarda o **hash do estado validado** (negócio e pagador) e a transição confere que não mudou; edição nos 60 s não passa com selo antigo | `02-design.md` §2.1; CA-2c |
| 3 | Chave e catálogo em **`settings.faturamento.*`**, não `settings.billing.*` (resolve o NV-3) | todos os arquivos |
| 4 | Webhook de saída leva `event_id` e a empresa emissora **pelo id do catálogo** | `02-design.md` §2.8, RF-15, CA-12 |

## Revisão do #290 por @cMoreiraSul (2026-12-08, commit `c82579f`): CHANGES_REQUESTED, corrigido nesta rodada (só documentação)
| # | Ponto | Correção | Onde |
|---|---|---|---|
| 1 | Negócio que já nasce ganho não tem como ser selado (`fn_lead_won_selar` pressupõe a linha) | Opção **(a)**: inserir **aberto**, selar e mover; a porta do `INSERT` **recusa sempre**; valida antes de gravar. Não quebra o CA-2c (vale para as portas a/b; a (c) tem teste próprio). Custo declarado e NV-7 | `02-design.md` §2.1; CA-2c |
| 2 | Num `BEFORE`, ler a tabela pelo id devolve a linha antiga: `UPDATE` combinado passaria | Hash calculado sobre **`NEW`** (`fn_ganho_estado_hash(crm_leads)`, `security definer`, independente da RLS); o `UPDATE` que ganha não pode mexer em coluna coberta pelo hash. Caso do comando combinado no CA-2c | `02-design.md` §2.1; CA-2c |
| 3 | `fn_ganhar_com_dados` não fecha com o selo | `security definer`, só `service_role`, filtro de organização e de papel no corpo, as duas revogações; grava, **recalcula o hash do que gravou, compara com o hash que o servidor validou** e sela por dentro. Por que não abre porta: §2.7 | `02-design.md` §2.7; CA-9; G3 e G5 |
| menor | `companies` → `crm_companies` (§1.6); "5 campos" → 4 (§2.2; o total é `value_cents`); "duas portas" → três | feitos | `02-design.md`; este arquivo |

## Segunda revisão do #290 por @cMoreiraSul (sobre `7f3451d`): corrigido (só documentação)
| # | Ponto | Correção | Onde |
|---|---|---|---|
| 1 (bloqueia) | `fn_ganhar_com_dados` é `security definer`, a RLS não vale dentro dela, e organização + papel não bastam: um atendente poderia ganhar e alterar negócio de funil sem acesso | **Duas travas.** (a) a rota lê negócio e pagador com o **cliente de sessão** (RLS valendo): negócio invisível → `404`; sem permissão no pagador → `403`. (b) dentro da função, o `p_actor` é fixado por `set_config(..., true)` e avalia o **mesmo** predicado da política `crm_leads_update` (`fn_can_view_pipeline` 2 arg, `fn_can_view_lead` 3 arg, citados com a linha do `baseline.sql`). Achado: esses predicados leem `auth.uid()`, que a `service_role` não tem, daí o `set_config`; ordem, escopo e custo declarados no **NV-8** | `02-design.md` §2.7; CA-9; G5 |
| 2 (menor) | O hash proposto deve ser pedido **antes** de ler os dados | Sequência reescrita (§2.7, passos 3 e 4) com a justificativa; caso novo no CA-2c ("ordem do hash") | `02-design.md` §2.7; CA-2c |

**G3 e G5 conferidos contra o desenho novo:** o G3 ganha `fn_ganho_estado_hash(crm_leads)`, `fn_ganho_estado_hash_atual` e a porta do `INSERT` que recusa sempre; o G5 ganha o `security definer` com `fn_ganho_estado_hash_proposto`. A ordem G3 → G4 → G5 continua: o G5 só chama selo que o G3 já criou.

**Obrigatório antes do G3:** ler o #265 (gatilhos de ganho/perda) — está no NÃO VERIFICADO e agora também no `04-tarefas.md`.

## Terceira revisão do #290 por @cMoreiraSul (sobre `dabb59c`): corrigido (só documentação)
| # | Ponto | Correção | Onde |
|---|---|---|---|
| 1 (bloqueia) | A trava (b) avaliava o acesso antes do `for update`: dono ou funil trocados entre a leitura da rota e a chamada autorizariam o ator sobre a linha antiga | Ordem nova: identidade → **`select … for update` da linha** → fixar o ator → predicado sobre `owner_user_id` e `pipeline_id` **da linha travada** → gravar. ⚠️ **Desvio do pedido, declarado:** o pedido punha o predicado antes do `set_config`, mas as peças do predicado leem `auth.uid()` e sem o ator fixado recusariam todos; por isso o `set_config` vem **entre** o `for update` e o predicado (continua depois da identidade, `is_local=true`, antes de qualquer gravação). Caso de corrida no CA-9 (duas conexões) | `02-design.md` §2.7 (3º a 6º); `03-testes.md` CA-9 |
| 2 | Qual regra a policy de UPDATE da empresa usa (NV-6) | Lido no `baseline.sql` do `develop`: `crm_companies_update` usa **só** `fn_role_at_least(organization_id,'agent')`, `using` e `with check` iguais, sem escopo de unidade. A trava (b) ganhou a conferência equivalente (papel ≥ `agent` + `organization_id = p_org`) e a do contato: `fn_can_view_contact(p_org, contact_id)` de `tenant_isolation_contacts_update`, cujo `with check` exige só pertencer à organização (o papel mínimo vem da rota). **NV-6 resolvido**, antes do G5 | `02-design.md` §2.7 (5º) |
| 3 | O invariante do `auth.uid()` foi conferido em pg17; o piso é pg15 | Caso e2e pela rota real ("salvar e ganhar") num Supabase local pg15 | `03-testes.md` |
| 4 | Citações "baseline linha N" | Trocadas por nome de policy, função ou trigger; as linhas citadas já estavam defasadas contra o `develop` (o apêndice do baseline cresce) | `02-design.md` |

## NÃO VERIFICADO
NV-1 se `required` é cobrado fora da tela · NV-2 **resolvido** (`crm_companies` está no `baseline.sql`) · NV-3 **resolvido** (ninguém lê `settings.billing`; a chave vai para `settings.faturamento`) · NV-4 se automação e webhook de entrada hoje
engolem a recusa · NV-5 busca de CEP existente no repo · NV-6 **resolvido** (empresa: `fn_role_at_least(...,'agent')` da `crm_companies_update`; contato: `fn_can_view_contact` da `tenant_isolation_contacts_update`, papel mínimo da rota) · NV-7 se algum gatilho de automação "entrou na etapa X" dispararia na etapa aberta intermediária da criação de negócio já ganho · NV-8 `set_config` local de `auth.uid()` dentro da função `definer`: roda só **depois** da conferência de identidade, sempre `is_local = true`, e a atribuição da mudança ao `p_actor` pelos gatilhos é o **comportamento desejado** (auditoria); falta só a prova (invariante do G5, `03-testes.md`); alternativa descartada: reescrever os predicados com o ator por parâmetro, que duplica a regra de acesso · o que o #265 (gatilhos de ganho/perda) já faz no ganho
(a spec não o leu: **ler antes do G3** para não duplicar o evento `lead.won`).

## Aprovação
- [x] Perguntas Q1 a Q9 respondidas (2026-12-08)
- [x] Spec aprovada pelo dono em 2026-12-08 (aprovação dada na conversa; G1 liberado)
- [ ] Issue aberta (a pasta usa o nome provisório; renomear com o número)
