# 01 — Requisitos

## Problema
A Cone Sul opera duas empresas na mesma instalação: **Conesul** (propriedade intelectual) e **Montanes** (jurídico). Hoje a organização só tem
departamentos, e eles só isolam conversas (`fn_can_view_conversation`, migrations 0253 e 0257). Consequências medidas no código:

- **Funil não pertence a ninguém.** `crm_pipelines` tem só `organization_id`; a política é `tenant_isolation_crm_pipelines_all`, org inteira.
- **Card (`crm_leads`) não conhece departamento.** `fn_can_view_lead(org, owner)` decide por papel e por `visibility_mode`; um `agent` em modo `all` vê todos os cards da organização.
- **Contato é visível a toda a organização** (`tenant_isolation_contacts_all`). O jurídico e a PI veem os mesmos clientes e os mesmos dados.
- **Não há nível "unidade".** O gerente é `manager` da organização inteira.
- **Número de WhatsApp não tem departamento** (a #135 está aberta). A conversa nasce sem setor.
- **"Um funil termina e outro começa" não existe.** `lead.won`, `lead.lost` e `lead.assigned` são gravados no `event_log`, mas o motor de automação só escuta cinco eventos (`lib/automation/engine.handler.ts:9`), e a ação `create_or_move_lead` recusa mover para outro funil (`cross_pipeline_move_not_allowed`, `lib/automation/actions/create-or-move-lead.ts`).
- **O funil de entrada é o `is_default` da organização** (`lib/leads/nascimento-do-lead.ts`), um só para todos os números.

O PRD-01 deixou `user_pipeline_access` fora do MVP "até um cliente real pedir" (`docs/prd/01-prd-platform-base.md` linhas 98 e 303). **O cliente real pediu** (dono do produto, 2026-12-07). Esta spec registra que a condição de entrada foi cumprida; o CLAUDE.md ("Permissão por pipeline NÃO entra no MVP") precisa ser atualizado no PR que entregar a tabela.

## Decisões do dono (verbatim resumido, 2026-12-07)
| ID | Decisão |
|---|---|
| D1 | UMA organização ("Cone Sul"), base ÚNICA de clientes. Conesul e Montanes são **unidades** dentro dela, nível novo acima dos departamentos. Um contato pode ser cliente das duas. Nada de duas organizações; nada de compartilhar contato entre organizações. |
| D2 | Departamento pertence a UMA unidade. Funil pertence a EXATAMENTE UM departamento. |
| D3 | Usuário pode pertencer a VÁRIOS departamentos (já é assim em `department_members`). |
| D4 | `agent`: acesso a funil é EXPLÍCITO. Pertencer ao departamento não dá acesso a funil nenhum; cada funil é liberado pessoa a pessoa. |
| D5 | `manager`: vê tudo (todos os departamentos e funis) das UNIDADES liberadas a ele pelo admin, e nada das outras. |
| D6 | Admin da organização e admin da plataforma veem tudo. |
| D7 | Contatos: o atendente só vê o contato que tem card ou conversa num funil/departamento liberado a ele. Busca por CPF/CNPJ de contato fora do alcance informa só "cliente já existe", sem expor dados. |
| D8 | Número de WhatsApp pertence a UM departamento. A conversa nasce no departamento do número e só quem é do departamento a vê. |
| D9 | Agente de IA por número entrega o lead qualificado num funil + etapa de entrada FIXOS. O funil de entrada é do mesmo departamento do número. |
| D10 | Lead GANHO no funil A cria um NOVO card no funil B (mesma organização, qualquer unidade), ligado ao mesmo contato, na etapa configurada. O card de A fica fechado como ganho. A automação precisa escutar `lead.won/lost/assigned`: é a primeira tarefa. |

## Requisitos
| ID | Requisito | Origem |
|---|---|---|
| RF-1 | Existe a entidade **unidade**, dentro da organização, com nome único. Departamento tem `unit_id`. | D1, D2 |
| RF-2 | Funil tem `department_id`. Um funil pertence a no máximo um departamento. | D2 |
| RF-3 | Existe o acesso por funil por pessoa (`user_pipeline_access`). Para `agent`, sem linha, sem acesso ao funil, mesmo sendo membro do departamento. | D4 |
| RF-4 | Existe o alcance do gerente por unidade (`manager_units`). O `manager` vê departamentos, funis, cards, conversas e contatos só das unidades dele. | D5 |
| RF-5 | `admin` e admin da plataforma veem tudo. | D6 |
| RF-6 | Visibilidade de card herda a do funil e soma ao modo de visibilidade que já existe (`own` etc.). Atividades, vínculos e notas do card herdam do card. | D4, D5 |
| RF-7 | Visibilidade de contato: `fn_can_view_contact` (tabela papel × objeto em `02-design.md` §3). Aplicada no banco (RLS) e na API/MCP. | D7 |
| RF-8 | Busca/criação por CPF/CNPJ de contato fora do alcance responde `cliente já existe` sem nenhum dado do contato. | D7 |
| RF-9 | Número de WhatsApp tem `department_id`. A conversa que chega nasce com `department_id` do número. | D8, #135 |
| RF-10 | O número guarda o funil e a etapa de entrada. O funil de entrada é do departamento do número (restrição de banco). O lead nasce ali. | D9 |
| RF-11 | O agente de IA do número entrega o lead qualificado nesse funil/etapa de entrada, e só ele escreve nos funis marcados (`pipeline_ids`, já existente). | D9 |
| RF-12 | Regra "ganho em A cria card em B": o motor de automação escuta `lead.won`, `lead.lost` e `lead.assigned`; a nova ação cria um card novo no funil B, no mesmo contato, ligado ao de A por `crm_lead_handoffs`. | D10 |
| RF-13 | A regra A→B é idempotente (duas entregas do mesmo evento criam um card só) e sem cascata infinita. | D10 |
| RF-14 | Tudo atrás do interruptor `organizations.settings.unit_access.enabled`, **desligado de fábrica**. Desligado, o comportamento é o de hoje. | doutrina de packaging |
| RF-15 | Instalação com 1 organização e sem unidades/departamentos funciona igual, sem edição manual de `.env` ou arquivo. Dados antigos (departamento sem unidade, funil sem departamento) falham ABERTO. | doutrina de packaging |
| RF-16 | Telas de configuração para: unidades; departamento→unidade; funil→departamento; acesso a funil por pessoa; unidades por gerente; número→departamento; entrada do número e do agente; regra A→B. Cada tela com porta na navegação. | pedido |
| RF-17 | Perder acesso nunca apaga nem esconde trabalho em silêncio: card do atendente que perdeu acesso vira aviso na Central do gerente. | Sistema Vivo, inv. 4 e 7 |
| RNF-1 | Segurança: a regra é do BANCO (RLS e funções `security definer`), e a API só a repete. Rota com client admin filtra por `organization_id` e pela mesma regra. | CLAUDE.md |
| RNF-2 | Desempenho: as funções de visibilidade avaliam o papel UMA vez por linha (lição da 0257) e têm índices para os `EXISTS`. Medição antes de ligar. | 0257 |
| RNF-3 | Cada PR é pequeno, independente e deixa o repo verde (tripla de migration: arquivo + apêndice do baseline + MANIFEST). | CLAUDE.md |

## Critérios de aceite
| ID | Critério | Cobre |
|---|---|---|
| CA-1 | Duas unidades (Conesul, Montanes), cada uma com um departamento e um funil. Um `manager` liberado só para Conesul não vê departamento, funil, card, conversa nem contato exclusivos da Montanes. Pelo banco, pela API e pelo MCP. | RF-4, RF-6, RF-7 |
| CA-2 | Um `agent` membro do departamento Comercial, **sem** linha em `user_pipeline_access`, não vê nenhum card dos funis do Comercial. Com a linha de UM funil, vê os cards desse funil (respeitando o `visibility_mode`) e nenhum do outro. | RF-3, RF-6 |
| CA-3 | O `admin` e o admin da plataforma veem tudo, nas duas unidades. | RF-5 |
| CA-4 | Um contato que é cliente das duas unidades aparece para o gerente de cada unidade, com os cards e conversas só da unidade dele. O atendente vê o contato só se tem card num funil liberado a ele ou conversa que ele vê. | RF-7 |
| CA-5 | Buscar um CPF/CNPJ de contato fora do alcance responde `cliente já existe` sem nome, telefone, e-mail, cards ou conversas. A criação do mesmo CPF responde igual (sem `23505` cru). | RF-8 |
| CA-6 | Mensagem que chega num número ligado ao departamento X cria a conversa com `department_id = X`. Quem não é de X não a vê. | RF-9 |
| CA-7 | O número só aceita como funil de entrada um funil do mesmo departamento (o banco recusa o resto). O lead de uma conversa nascida nesse número cai no funil/etapa de entrada. | RF-10, RF-11 |
| CA-8 | Marcar o card de A como ganho cria exatamente UM card em B, no mesmo contato, na etapa configurada, com vínculo em `crm_lead_handoffs`. O card de A segue `won`. Reentregar o mesmo evento não cria o segundo. | RF-12, RF-13 |
| CA-9 | Regra A→B→A é recusada ao salvar. A cadeia A→B→C é permitida (Q-10): cada salto é uma regra própria, disparada por um ganho novo; o sistema recusa regra que feche ciclo e nunca dispara dois saltos no mesmo evento. | RF-13 |
| CA-10 | Com `unit_access` desligado e dados antigos, nenhuma tela, rota ou política muda de resultado (suíte existente verde, sem alteração). | RF-14, RF-15 |
| CA-11 | Retirar o acesso de um atendente a um funil com cards atribuídos a ele gera aviso na Central do gerente com a contagem; os cards não mudam de dono. | RF-17 |
| CA-12 | Apagar/arquivar o funil de entrada de um número é recusado (409) enquanto o número o referenciar; se acontecer por outro caminho, o lead cai no funil padrão e a Central avisa. | RF-10, RF-17 |

## Fora de escopo
- Passagem de contato ou card **entre organizações diferentes**. Não há duas organizações (D1).
- Permissão por **etapa** ou por **campo** do funil.
- Compartilhar o histórico de conversa de uma unidade com a outra. O contato é um só; as conversas continuam do departamento.
- Faturamento, cota ou limite por unidade.
- Marca própria (white-label) por unidade: segue por organização (`docs/white-label.md`).
- Reatribuir, sem ato explícito, conversas e cards existentes quando algo é ligado a um departamento (a #135 já sugere "nada muda sozinho").
- Cadeia que se fecha em ciclo (recusada ao salvar a regra).
- Mudar o isolamento de **departamento** já entregue na #67 (conversas): esta spec só soma o nível unidade e o acesso por funil.

## Perguntas em aberto
Estão em [`05-revisao.md`](05-revisao.md), seção "Perguntas em aberto" (Q-1 a Q-12). As que bloqueiam o design de um PR específico dizem qual.
