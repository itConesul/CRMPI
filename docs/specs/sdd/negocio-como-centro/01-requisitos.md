# 01 — Requisitos

## Problema
O Pipedrive trata o negócio como o centro: uma empresa ou pessoa com vários negócios ao mesmo tempo é o caso normal (ex.: marca e
patente do mesmo cliente). No CRM de hoje, o negócio tem só `contact_id` opcional; a empresa mora em `contacts.company_id`, então
"a empresa do negócio" é inferida da pessoa, não existe negócio só de empresa, e não há segunda pessoa no negócio. Sem isso não
migramos do Pipedrive.

## Requisitos
| ID | Requisito | Origem |
|---|---|---|
| RF-1 | O negócio tem a sua própria empresa (opcional), independente da empresa do contato. | Regra do dono: negócio é o centro |
| RF-2 | O negócio tem participantes: outras pessoas, cada uma com um papel opcional. A pessoa principal continua em `contact_id`. | Idem |
| RF-3 | TODA submissão de cadastro cria um negócio novo. O sistema nunca deduplica o negócio. | Idem |
| RF-4 | Pessoa: "buscar existente" (CPF, telefone E.164 ou e-mail, na ordem de `identity_resolution`) ou "criar nova". | Idem |
| RF-5 | Empresa: "buscar existente" (CNPJ, depois nome) ou "criar nova". | Idem |
| RF-6 | Funcionam os quatro casos (pessoa nova ou existente × empresa nova ou existente), mais só pessoa, só empresa, e participantes adicionais. | Idem |
| RF-7 | Cada captura por webhook cria um negócio novo, reaproveita a pessoa por identidade e a empresa por CNPJ. | Idem |
| RF-8 | O negócio mostra pessoa, empresa e participantes; a ficha do contato e a da empresa listam TODOS os negócios deles que o usuário pode ver. | Idem |
| RF-9 | Toda mutação (vincular, trocar, remover) gera audit e evento em `event_log`. | CLAUDE.md |
| RNF-1 | Nada nesta spec abre brecha na visibilidade organização → unidade → departamento → funil. Participante só é visível a quem vê o negócio. | Doutrina, spec 263 |
| RNF-2 | A empresa de OUTRA organização é recusada pelo BANCO (FK composta), não só pela rota. | Doutrina multi-tenant |
| RNF-3 | Pessoa e empresa nunca são criadas sem negócio na mesma operação (sem dado órfão, sem CPF guardado sem finalidade). | LGPD |
| RNF-4 | `Idempotency-Key` continua valendo no POST. | CLAUDE.md |

## Critérios de aceite
| ID | Critério | Cobre |
|---|---|---|
| CA-1 | Dois cadastros seguidos com a MESMA pessoa e a MESMA empresa criam DOIS negócios, ambos ligados às mesmas pessoa e empresa. | RF-3, RF-4, RF-5 |
| CA-2 | Os quatro casos, pela tela, terminam com o negócio mostrando a pessoa e a empresa certas. | RF-6 |
| CA-3 | Só pessoa, só empresa e pessoa + 2 participantes funcionam pela tela. | RF-6, RF-2 |
| CA-4 | Vincular o negócio a uma empresa NÃO altera `contacts.company_id` do contato. | RF-1 |
| CA-5 | Banco recusa `crm_leads.company_id` e participante de outra organização (sabotagem: sem a FK composta o teste reprova). | RNF-2 |
| CA-6 | Quem não vê o negócio (`fn_can_view_lead`) não vê os participantes dele, nem o conta na ficha da empresa ou do contato. | RNF-1, RF-8 |
| CA-7 | `fn_can_view_lead` devolve o mesmo para quem já via o negócio antes (nenhuma assinatura nem corpo muda). | RNF-1 |
| CA-8 | Falha ao criar o negócio no meio da operação não deixa pessoa nem empresa novas para trás. | RNF-3 |
| CA-9 | A mesma `Idempotency-Key` duas vezes cria UM negócio. | RNF-4 |
| CA-10 | Uma captura por webhook com pessoa e CNPJ já conhecidos cria negócio novo e reaproveita ambos; o MESMO evento reenviado (mesmo `external_id`) não cria outro. | RF-7 |
| CA-11 | Cada vínculo, troca e remoção gera 1 linha de audit e 1 evento. | RF-9 |
| CA-12 | A ficha da empresa lista dois negócios abertos dela, na mesma tela. | RF-8 |

## Fora de escopo
- Tipos de atividade, produtos no negócio, probabilidade, "visível para" por negócio (backlog do dono).
- Os sete campos do negócio (Frente 9, spec própria `campos-do-negocio`).
- Mesclar empresas duplicadas; mesclar negócios.
- Importação do Pipedrive em si (esta spec só garante que o destino existe).

## Decisões em aberto (cada uma com a recomendação)
| ID | Pergunta | Recomendação e porquê |
|---|---|---|
| D1 | `company_id` direto em `crm_leads`, independente de `contacts.company_id`? | **Sim**, nullable, FK composta `(organization_id, company_id)` → `crm_companies (organization_id, id)`, `on delete set null (company_id)`. É o mesmo molde que o `contacts_company_fk` já usa. Vincular o negócio não mexe na empresa do contato (CA-4). |
| D2 | Participantes: tabela própria ou ampliar `crm_lead_links`? | **Tabela própria `crm_lead_participants`.** Pela DIRC é *Referenciar*, e `crm_lead_links.target_id` é `uuid` SEM FK (polimórfico): não impede participante de outra organização nem apontando para nada (anti-patterns 4 e 8). A tabela própria tem FK composta dos dois lados, `unique (lead_id, contact_id)` e o `papel`, que não cabe no `link_kind` livre. Evita também esticar o `CHECK` de `target_kind`. |
| D3 | Contato sem empresa num negócio com empresa: herda a empresa? | **Não, nunca em silêncio.** A empresa do contato é fato da pessoa; o negócio é outro fato. A tela oferece um botão explícito "vincular esta pessoa à empresa", que é mutação própria, com audit. |
| D4 | Backfill: copiar `contacts.company_id` para `crm_leads.company_id`? | **Sim, uma vez**, só onde `crm_leads.company_id is null`, pelo `contact_id` do próprio negócio e na MESMA organização, no apêndice do baseline (idempotente, sem ID fixo). **Sem gatilho de sincronia depois** (seria o anti-pattern 5: dois campos sincronizados). Os negócios antigos passam a ter a empresa que a pessoa tinha no dia do backfill; é o melhor dado disponível e é declarado. |
| D5 | Criar pessoa + empresa + negócio (+ participantes): função atômica no banco ou sequência de gravações com compensação? | **Função atômica** `fn_criar_negocio` (security definer, só `service_role`). Os quatro casos criam até 3 linhas; uma falha no meio deixaria pessoa com CPF sem negócio (RNF-3) ou negócio sem pessoa. É a mesma lógica da decisão da Q-1 da spec 68b. Custo: migration + proposta de schema na issue. |
| D6 | Pessoa existente, mas FORA do alcance do usuário (outra unidade/setor): o que a busca responde? | **Não revela quem é.** Resposta `contact_exists_out_of_scope` sem id nem nome (o mesmo desenho do `fn_contact_exists_by_document` da spec 264), e a tela diz "esta pessoa já existe e está fora do seu alcance; peça a um gerente". Nunca cria duplicata em silêncio, nunca vaza. |
| D7 | Anonimização: o que acontece com o vínculo? | **Participante e `company_id` do negócio permanecem**; o contato vira `Cliente Anonimizado #N` e a linha de participante só aponta para ele. Empresa é pessoa jurídica. **Não medido:** se existe caminho de anonimização para empresa MEI cujo nome é o da pessoa (hoje só o contato é anonimizado). Se não existir, é pendência de LGPD a registrar, não a decidir aqui. |
