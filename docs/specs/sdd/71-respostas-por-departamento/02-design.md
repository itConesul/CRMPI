# 02 — Design

## 1. O que existe hoje (verificado em `d6fcc0a`)
| Peça | Onde | Observação |
|---|---|---|
| Tabela `message_templates` | `baseline.sql`, migration 0060 | `owner_user_id` nulo = compartilhada; sem departamento |
| Policies | idem | lê: compartilhadas e as próprias; grava: própria (`agent`+) ou compartilhada (`manager`+) |
| API | `app/api/v1/message-templates/` | usa a sessão do usuário, então a RLS vale |
| Menu `/` e tela | `useMessageTemplates`, `TemplateMenu`, `/app/templates` | |
| Departamentos | `departments`, `department_members` | `unique (id, organization_id)` permite FK composta |
| Departamento da conversa | `conversations.department_id` | **não** vai no `SELECT_COLS` da lista de conversas |
| Apagar departamento | `deleteDepartmentHandler` | recusa com conversas ou números ligados |
| Ferramentas MCP | `lib/operacao/modelos-de-mensagem.ts` | cliente administrador (`lib/mcp/server.ts:41`), filtro só por organização: **devolve pessoais de todos** |
| Follow-up | `lib/agent-engine/agent/followup-turn.ts` | lê o corpo pelo identificador |

## 2. Decisão de design
- A restrição de leitura mora na **RLS**, para valer na tela e na API de dados.
- O filtro pelo departamento da conversa é do **menu**, porque é conveniência e não segurança.
- Nas ferramentas MCP, que ignoram a RLS, o filtro é explícito no código.
- Resposta sem nenhuma ligação é de toda a equipe.
- Gravar resposta e ligações é uma função `security invoker`: uma transação, com a RLS valendo.

## 3. Contratos
- `POST` e `PATCH /api/v1/message-templates`: campo opcional `department_ids` (lista vazia = toda a equipe).
- `GET`: devolve `department_ids`.
- Conversa: passa a devolver `department_id`.
- `DELETE /api/v1/departments/:id`: novo motivo de 409.

## 4. Dados (proposta de schema, para aprovação na #71)
Uma tabela nova de ligação, `message_template_departments`. Em `message_templates`, só uma constraint.

| Objeto | Detalhe |
|---|---|
| Colunas | `organization_id`, `template_id`, `department_id`, `created_at`; chave `(template_id, department_id)` |
| FK da resposta | `(template_id, organization_id)` → `message_templates (id, organization_id)`, `on delete cascade` |
| FK do departamento | `(department_id, organization_id)` → `departments (id, organization_id)`, sem cascata: é o que recusa apagar |
| `message_templates` | ganha `unique (id, organization_id)`, exigido pela FK composta (`id` já é chave, então nenhum dado existente a viola) |
| RLS da ligação | leitura: membros da organização; escrita: `manager`+, em resposta compartilhada. Policies **separadas por comando**, para a de leitura não consultar `message_templates` e criar recursão |
| RLS de `message_templates` | a compartilhada com ligação só é lida por membro de um dos departamentos ou `manager`+ |
| Função | grava resposta e ligações; `security invoker`; `EXECUTE` revogado de `public` e `anon` |

Para quem já instalou: nenhuma resposta existente ganha ligação, então nada muda; o `update.sh` basta.

## 5. Rastreabilidade
RF-21 → API e formulário; RF-22 → `TemplateMenu` e `department_id` da conversa; RF-23 e RNF-22 → migration;
RF-24 → `TemplatesClient`; RF-25 → `deleteDepartmentHandler`; RF-26 → `modelos-de-mensagem.ts`; RF-27 → função de gravação.

## 6. Living System Checklist
| Item | Resposta |
|---|---|
| Entrada e saída | formulário de respostas rápidas → menu `/` do composer |
| Log | `template.created` e `template.updated` passam a registrar os departamentos |
| Tela e porta | `/app/templates`, já na navegação |
| Anti-morte | resposta não fica órfã: o departamento não pode ser apagado com ela |
| Laço de retorno | quem apaga o departamento recebe a contagem e decide para onde vão as respostas |

## 7. Riscos
- Vários departamentos custam uma tabela, duas policies e uma função a mais que uma coluna. Foi a escolha em Q-1.
- Atendente sem departamento deixa de ver respostas que a gerência mover para um setor. É o efeito pedido.
- A restrição vale mesmo em organização que não restringe a visibilidade das conversas por setor.
- Com o #272, departamento ganha mais peso (unidade e funil). A regra aqui usa só o vínculo com o departamento.
