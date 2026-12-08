# 02 — Design

## 1. O que existe hoje (verificado na `develop` em `369f093`)
| Peça | Onde | Observação |
|---|---|---|
| Tabela `message_templates` | `baseline.sql`, migration 0060 | `owner_user_id` nulo = compartilhada; sem departamento |
| Policies | idem | lê: compartilhadas e as próprias; grava: própria (`agent`+) ou compartilhada (`manager`+). A de escrita é `for all`, então o `using` dela **também vale como leitura** |
| Unidades | `organization_units`, `departments.unit_id` | já na `develop`; `manager_units` (#271) e `fn_unit_access_on` (#272) ainda não |
| API | `app/api/v1/message-templates/` | usa a sessão do usuário, então a RLS vale |
| Menu `/` e tela | `useMessageTemplates`, `TemplateMenu`, `/app/templates` | |
| Departamentos | `departments`, `department_members` | `unique (id, organization_id)` permite FK composta |
| Departamento da conversa | `conversations.department_id` | **não** vai no `SELECT_COLS` da lista de conversas |
| Apagar departamento | `deleteDepartmentHandler` | recusa com conversas ou números ligados |
| Ferramentas MCP | `lib/operacao/modelos-de-mensagem.ts` | cliente administrador (`lib/mcp/server.ts`), então o filtro é do código; hoje só compartilhadas (#283). Só leem |
| Quem chama o MCP | `lib/mcp/alcance-do-token.ts` | token (criado só por `admin`, com alcance `organization` ou `departments`) ou o agente nativo (`sistema`). Não há `manager` |
| Follow-up | `lib/agent-engine/agent/followup-turn.ts` | lê o corpo pelo identificador |

## 2. Decisão de design
- A restrição de leitura mora na **RLS**, para valer na tela e na API de dados.
- O filtro pelo departamento da conversa é do **menu**, porque é conveniência e não segurança.
- Nas ferramentas MCP, que ignoram a RLS, o filtro é explícito no código.
- Resposta sem nenhuma ligação é de toda a equipe.
- Gravar resposta e ligações é uma função `security invoker`: uma transação, com a RLS valendo.
- O alcance do `manager` vem da spec 263 e só restringe com o interruptor ligado (`fn_unit_access_on`).

### Quem faz o quê com resposta de departamento
| Quem | Lê | Cria, edita, apaga |
|---|---|---|
| `admin` | todas | todas |
| `manager`, interruptor desligado | todas | todas |
| `manager`, interruptor ligado | as com **algum** departamento ao alcance | as com **todos** os departamentos ao alcance |
| `agent`, `viewer` | as de um departamento seu | nenhuma |
| token `departments` (MCP) | as com algum departamento do token | não há ferramenta de escrita |
| token `organization` e agente nativo (MCP) | todas as compartilhadas | não há ferramenta de escrita |

A leitura de plataforma (`fn_is_platform_admin`) fica como está. No MCP não há `manager`: o que separa uma
unidade da outra é o alcance do token.

## 3. Contratos
- `POST` e `PATCH /api/v1/message-templates`: campo opcional `department_ids` (lista vazia = toda a equipe).
- `GET`: devolve `department_ids`.
- Conversa: passa a devolver `department_id`.
- `POST`, `PATCH` e `DELETE`: 403 quando o `manager` lê a resposta ou o departamento pedido, mas não o alcança;
  404 quando não lê a resposta. Hoje o `PATCH` responde 404 a qualquer recusa da RLS.
- `DELETE /api/v1/departments/:id`: novo motivo de 409, no mesmo `deleteDepartmentHandler` que o #271 altera.
  Entra ao lado da recusa por funil (409 no #271), inclusive na nova tentativa depois da recusa por conversa.

## 4. Dados (proposta de schema, para aprovação na #71)
Uma tabela nova de ligação, `message_template_departments`. Em `message_templates`, só uma constraint.

| Objeto | Detalhe |
|---|---|
| Colunas | `organization_id`, `template_id`, `department_id`, `created_at`; chave `(template_id, department_id)` |
| FK da resposta | `(template_id, organization_id)` → `message_templates (id, organization_id)`, `on delete cascade` |
| FK do departamento | `(department_id, organization_id)` → `departments (id, organization_id)`, sem cascata: é o que recusa apagar |
| `message_templates` | ganha `unique (id, organization_id)`, exigido pela FK composta (`id` já é chave, então nenhum dado existente a viola) |
| RLS da ligação | leitura: membros da organização; escrita: `manager`+, em resposta compartilhada, com alcance do departamento da linha **e** de todos os já ligados à resposta. Policies **separadas por comando**, para a de leitura não consultar `message_templates` e criar recursão |
| RLS de `message_templates` | `message_templates_write` deixa de ser `for all` e é refeita por comando, senão soma à leitura. Leitura e escrita da compartilhada com ligação seguem a tabela do §2. `update` e `delete` conferem o alcance na própria tabela, porque a cascata da FK não passa pela RLS da ligação |
| Funções de alcance | `security definer`, `stable`: decidem leitura e gestão a partir das ligações, sem recursão entre as policies |
| Função de gravação | grava resposta e ligações; `security invoker` |
| `EXECUTE` | revogado de `public` e `anon` em todas as funções novas |

A migration é numerada depois das da pilha da 263 e só é escrita com `manager_units` e `fn_unit_access_on`
na `develop`.

Para quem já instalou: nenhuma resposta existente ganha ligação, então nada muda; o `update.sh` basta.

## 5. Rastreabilidade
RF-21 → API e formulário; RF-22 → `TemplateMenu` e `department_id` da conversa; RF-23 e RNF-22 → migration;
RF-24 → `TemplatesClient`; RF-25 → `deleteDepartmentHandler`; RF-26 → `modelos-de-mensagem.ts`; RF-27 → função de gravação;
RF-28 → migration e API.

## 6. Living System Checklist
| Item | Resposta |
|---|---|
| Entrada e saída | formulário de respostas rápidas → menu `/` do composer |
| Log | `template.created` e `template.updated` passam a registrar os departamentos |
| Tela e porta | `/app/templates`, já na navegação |
| Anti-morte | resposta não fica órfã: o departamento não pode ser apagado com ela |
| Laço de retorno | quem apaga o departamento recebe a contagem e decide para onde vão as respostas |

## 7. Riscos
- Vários departamentos custam uma tabela, as policies dela e funções a mais que uma coluna. Foi a escolha em Q-1.
- Resposta com departamentos de duas unidades só é alterada pelo `admin` ou por `manager` das duas.
- Atendente sem departamento deixa de ver respostas que a gerência mover para um setor. É o efeito pedido.
- A restrição vale mesmo em organização que não restringe a visibilidade das conversas por setor.
- `agent` e `viewer` seguem só o vínculo com o departamento; unidade e funil não entram na regra deles.
