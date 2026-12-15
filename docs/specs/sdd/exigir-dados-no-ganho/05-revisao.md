# 05 — Revisão e aprovação

**Estado:** `aprovada` (2026-12-08); **revisão 2 do dono incorporada em 2026-12-09** (contrato com o `agents_law`, só documentação; ver abaixo). Implementação em andamento, começando pelo G1.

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

## Revisão 2 do dono (2026-12-09): o consumidor do webhook é o `agents_law` (Gringotts), que emite OS e boletos no Omie
Três lacunas e um ajuste menor no **contrato**, achados na revisão da spec. Só documentação; **nenhum código e nenhuma migration**. O #291 (G1) **não** foi tocado: o que ele precisa absorver está em `04-tarefas.md`.

| # | Pedido | Incorporado | Onde |
|---|---|---|---|
| 1 (bloqueante) | **Documento do pagador.** O webhook segue **sem CPF/CNPJ** (RF-15 mantido). Busca autenticada `GET /api/v1/leads/{id}/faturamento`, só com bearer server-to-server de escopo `faturamento:read`; devolve o pagador com o documento revelado pelo fluxo do P2; revelação auditada (`lead.faturamento_revealed`, ator = token, sem o valor); só para negócio ganho com selo válido; rate limit e `X-Request-Id`; isolamento entre 2 organizações; teste que reprova 11/14 dígitos em log/audit. Entra no G6 | RF-16, CA-13 e CA-13e; §2.9. **Dois achados de medição que a revisão não tinha:** (a) as rotas REST de usuário **só aceitam sessão**; o bearer `tok_...` só é consumido pelo MCP, pelas rotas de cron e pelas internas, então a rota exige um **caminho novo de autenticação por token em REST** (o CLAUDE.md promete "auth dual", a REST cumpre só a metade cookie); (b) a revelação do P2 é de **pessoa** (`manager`+ com motivo escrito), então para máquina quem autoriza é o escopo do token, com motivo fixo, e a rota do P2 **não** é reaproveitada. "Selo válido" no tempo da busca só se prova se o **selo consumido não for apagado** (`consumido_em`), ajuste no G3 | `01` RF-16/CA-13, `02` §2.9 e §6, `03`, `04` |
| 2 | **Serviço por id.** O `id` no catálogo é a chave de integração (Cone Sul: código do Omie, ex.: `SRV00022`; demais organizações: texto livre do admin, único). `faturamento_servico` guarda o id; o webhook leva `faturamento.servico_id`, nunca o nome; renomear o serviço não muda o id | RF-17, CA-14; §2.3 e §2.8. O id não é editável depois de criado (mudar o id é criar outro serviço) | `01`, `02`, `03` |
| 3 | **Serviços por empresa.** `settings.faturamento.catalogo = { empresas: [{ id, nome, formas, servicos: [{ id, nome }] }] }`; a tela filtra serviços pela empresa; `validar-ganho` recusa serviço que não pertence à empresa (`servico_fora_da_empresa`). Afeta G1/G2 | RF-18, CA-15; §2.3. **Decisão minha, a confirmar:** ids únicos em **todo** o catálogo (um serviço pertence a uma só empresa), para `empresa_emissora_id` + `servico_id` não ficarem ambíguos. O G1 já está implementado com o catálogo **plano**; precisa absorver (`04-tarefas.md`) | `01`, `02`, `03`, `04` |
| 4 (menor) | **Parcelas estruturadas** no webhook: `faturamento.parcelas = [{ vencimento: "AAAA-MM-DD", valor_cents: int, forma: "PIX"\|"BOLETO" }]`, parseadas pelo servidor; o texto fica só na tela | RF-15 ajustado, CA-16; §2.8. O `Parcela` do G1 já tem `data` ISO e `centavos`: só se renomeia na saída | `01`, `02`, `03` |

**Respostas do dono (2026-12-09), incorporadas:**
| # | Resposta | Onde |
|---|---|---|
| NV-9 | **Fechado.** O `lead.won` sai pelo envelope do `call_webhook`: trigger `fn_emit_event_on_lead_change` → `fn_log_event` → `event_log` → `lib/automation/engine.ts` → ação `call_webhook`. Conferido no código: o `data` real **não** leva `event_id` nem `faturamento` (o G6 os acrescenta), leva `lead_id` e `value_cents` no topo (o exemplo foi corrigido), e **não** leva `pipeline`/`stage` (hidratados, não projetados) | `02` §2.8; `04` G6 |
| Q10 | **Aceito.** O ganho sem selo não passa pela busca; o caminho é humano: um `manager`+ revela o documento pelo P2, com motivo escrito | `02` §2.9; `01` RF-16 |
| Q11 | **Confirmado:** id único em todo o catálogo da organização. Porquê: afrouxar para "único por empresa" depois é seguro; apertar exigiria deduplicar dados de clientes | `02` §2.3 |
| Selo consumido | Expurgado pelo cron `data-retention` (função nova, prazo padrão 90 dias, piso 30 no corpo). **O selo nunca consumido: 7 dias** (padrão; knob; piso de 1 dia no corpo), ajustado em 2026-12-09 do 1 dia inicial, para dar folga a uma queda do consumidor ou a uma regra de `call_webhook` desligada num fim de semana | `02` §6; `04` G3 |
| Bearer em REST | A §2.9 passa a exigir o que a doutrina manda: `Authorization` (nunca query), hash SHA-256, escopo do enum fechado, audit de cada consulta, rate limit com `X-RateLimit-*` e `Retry-After` | `02` §2.9; `03` CA-13b |
| Q12 | **G1b, em PR separado depois do merge do #291.** O #291 (já aprovado) não recebe commit novo; o catálogo aninhado, a falta `servico_fora_da_empresa` e o teste do id do serviço entram no G1b | `04` |
| G6 | O guia de ativação do contrato diz que (a) é preciso criar a regra `lead.won` → `call_webhook` e (b) a deduplicação é pelo `X-Deskcomm-Event-Id`, nunca pelo `occurred_at` | `02` §2.8; `04` G6; `03` CA-12 |

**Contrato previsto com payload de exemplo completo e fictício:** `02-design.md` §2.8 (o arquivo `docs/integrations/webhook-ganho-agents-law.md` nasce no G6).

**Para depois (fora de escopo):** importar o catálogo de serviços de uma fonte externa (`listar_servicos` do `agents_law`). Registrado em `01-requisitos.md` e `04-tarefas.md`.

**Perguntas novas ao dono (não inventei resposta):**
| # | Pergunta | Recomendação | Bloqueia |
|---|---|---|---|
| **Q10** (**aceito em 2026-12-09**, ver acima) | A busca do RF-16 responde **só** para negócio ganho **com selo**. Negócio ganho **antes** de a chave ligar (legado, RF-14) ou com a chave **desligada** não tem selo, logo o `agents_law` **não consegue** o documento dele. Aceita (faturamento só do que passou pela regra) ou o legado também deve ser faturável? | Aceitar: é a leitura literal do pedido e o legado é "não revalidado" por decisão | G6 |
| **Q11** (**confirmado em 2026-12-09**) | O `id` de serviço é único em **todo** o catálogo da organização, ou só dentro da empresa? | Em todo o catálogo | G2 |
| **Q12** (**decidido em 2026-12-09: G1b**) | O G1 (#291), já aprovado, absorve o catálogo aninhado e a falta nova num **commit adicional** (nova aprovação) ou num **PR "G1b"** depois do merge? | G1b, para não invalidar a aprovação | G1 |

## Pagador = vínculo do negócio (decisão do dono, 2026-12-13)

**Decisão:** o pagador começa como a **empresa** (`crm_leads.company_id`) ou, sem empresa, a **pessoa** (`crm_leads.contact_id`) do negócio, ambos da
Frente 8. Pode ser trocado, e **não existe um segundo vínculo paralelo**.

| O que muda | Onde |
|---|---|
| `resolverPagador` lê `crm_leads.company_id`, não `contacts.company_id` | `02` §2.4 |
| Trocar o pagador grava no vínculo do negócio, sem coluna nem tabela de pagador | `02` §2.4 |
| O selo (`fn_ganho_estado_hash`) cobre o `company_id` do negócio | `02` §2.4 |
| O P4 (N empresas por contato) deixa de ser pendência: o pagador não passa por `contacts.company_id` | `02` §1, item 8 |

**Interpretação minha, a confirmar:** "pode ser trocado" = trocar **o vínculo do negócio** (a empresa ou a pessoa dele), de modo que a mudança
também aparece na tela do negócio. Se a intenção era poder trocar o pagador **sem** mexer no negócio, isso exigiria o segundo vínculo que a
decisão proíbe; não adotei.
**Dependência:** o G3 só começa depois da T1 da Frente 8 estar na `develop`. Esta rodada é só documentação.

## NÃO VERIFICADO
NV-1 se `required` é cobrado fora da tela · NV-2 **resolvido** (`crm_companies` está no `baseline.sql`) · NV-3 **resolvido** (ninguém lê `settings.billing`; a chave vai para `settings.faturamento`) · NV-4 se automação e webhook de entrada hoje
engolem a recusa · NV-5 busca de CEP existente no repo · NV-6 **resolvido** (empresa: `fn_role_at_least(...,'agent')` da `crm_companies_update`; contato: `fn_can_view_contact` da `tenant_isolation_contacts_update`, papel mínimo da rota) · NV-7 se algum gatilho de automação "entrou na etapa X" dispararia na etapa aberta intermediária da criação de negócio já ganho · NV-8 `set_config` local de `auth.uid()` dentro da função `definer`: roda só **depois** da conferência de identidade, sempre `is_local = true`, e a atribuição da mudança ao `p_actor` pelos gatilhos é o **comportamento desejado** (auditoria); falta só a prova (invariante do G5, `03-testes.md`); alternativa descartada: reescrever os predicados com o ator por parâmetro, que duplica a regra de acesso · o que o #265 (gatilhos de ganho/perda) já faz no ganho
(a spec não o leu: **ler antes do G3** para não duplicar o evento `lead.won`).
**Acrescentados na revisão 2 (2026-12-09):** NV-9 **fechado** (o `lead.won` sai pelo `call_webhook`; diferenças no `02` §2.8) · NV-10 **medido**: token criado por `POST /api/v1/settings/api-tokens`, `scopes` é texto livre sem lista fechada; o G6 fecha o enum · NV-11 se o `department_scope` do token deve limitar a busca do RF-16 (ler `lib/mcp/alcance-do-token.ts`)

## Aprovação
- [x] Perguntas Q1 a Q9 respondidas (2026-12-08)
- [x] Spec aprovada pelo dono em 2026-12-08 (aprovação dada na conversa; G1 liberado)
- [ ] Issue aberta (a pasta usa o nome provisório; renomear com o número)
