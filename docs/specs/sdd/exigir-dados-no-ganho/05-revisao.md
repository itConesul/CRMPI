# 05 — Revisão e aprovação

**Estado:** `em-revisao` — perguntas Q1–Q9 respondidas em 2026-12-08; **falta o dono registrar a aprovação da spec**. Nenhuma migration nem código antes disso.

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
| **Q2** | O campo **"Empresa (select)"** dos campos de faturamento é a **empresa emissora do seu grupo** (o exemplo "Montanes só BOLETO" sugere isso, e as opções vêm de configuração) — **não** a empresa-cliente do cadastro (`companies`), que é o pagador. Confirma? | Sim, emissora | G2 |
| **Q3** | **"Valor total"** como campo `number` do funil **duplica** `crm_leads.value_cents` (DIRC). Usar `value_cents` como fonte e só exigi-lo, **sem** o campo `faturamento_valor_total`? | `value_cents` como fonte | G1 |
| **Q4** | A soma das parcelas é comparada ao valor total em **centavos inteiros**; "Valor total" em reais (ex.: `1.500,00`) é convertido sem float. Aceita? Se a Q3 for sim, a comparação é contra `value_cents`. | Sim | G1 |
| **Q5** | O pagador-empresa exige "**e-mail de cobrança**", mas `companies` só tem `email`. Usar `email` como e-mail de cobrança, ou criar `billing_email`? | Usar `email` | G1 |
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
| Q4 a Q9 | Como recomendado: centavos inteiros; `companies.email` como e-mail de cobrança; empresa **principal** paga se houver P4; item da Central a todos os gerentes sem responsável; recusa por linha em importação e `bulk`; desligar a chave não remove campos |

## NÃO VERIFICADO
NV-1 se `required` é cobrado fora da tela · NV-2 `companies` no apêndice do baseline · NV-3 que ninguém lê `settings.billing` · NV-4 se automação e webhook de entrada hoje
engolem a recusa · NV-5 busca de CEP existente no repo · NV-6 papel mínimo para editar contato/empresa · o que o #265 (gatilhos de ganho/perda) já faz no ganho
(a spec não o leu: **ler antes do G3** para não duplicar o evento `lead.won`).

## Aprovação
- [x] Perguntas Q1 a Q9 respondidas (2026-12-08)
- [ ] Spec aprovada pelo dono (registrar aqui: data e quem)
- [ ] Issue aberta (a pasta usa o nome provisório; renomear com o número)
