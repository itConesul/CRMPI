# 02 — Design

## 1. O que existe (lido no código)
- `lib/mcp/server.ts`: um client admin por servidor; o `McpContext` leva organização, papel e ator, sem setor.
- `lib/mcp/auth.ts`: papel e ator saem de `api_tokens.scopes` (`role:…`, `actor:ai_agent`). Só `app/api/mcp/route.ts` o usa.
- `app/api/v1/settings/api-tokens/route.ts`: só `admin` cria; `scopes` é uma lista livre de strings.
- `lib/ai/runtime/agent.ts` e `lib/agent-engine/edge/crm/mcp-tools.ts`: o runtime nativo monta o `McpContext` em
  processo, com token efêmero (`lib/ai/runtime/mcp_token.ts`).
- `lib/visibilidade/{regra,carregar,filtros}.ts`: a decisão da T3.4, com atores `usuario` e `sistema`. `token` ficou reservado.
- `tests/unit/visibilidade-varredura.excecoes.ts`: categoria `mcp`, teto 6.

## 2. Decisão
### 2.1 De onde vem o ator
**Pelo caminho de entrada, nunca pelos escopos.** Os escopos são texto livre escrito por quem cria o token; se
`actor:ai_agent` isentasse, bastaria digitá-lo.

| Caminho | Ator |
|---|---|
| HTTP `/api/mcp` (`createMcpServer`) | `token`, com o alcance lido da linha do token |
| Runtime nativo em processo | `sistema`, com motivo escrito |

`McpContext.visibilidade` é **obrigatório** no tipo: quem monta o contexto declara o ator ou não compila.

### 2.2 O ator `token`
`{ tipo: "token"; tokenId; organizationId; alcance: "organizacao" | { setores: string[] } }`

| Isolamento | Alcance | Vê |
|---|---|---|
| desligado | qualquer | tudo (como hoje) |
| ligado | `organizacao` | tudo |
| ligado | setores | conversa sem setor ou de um dos setores. Lista vazia: só sem setor |

O papel do token continua valendo para **o que ele pode fazer**; não amplia o que ele **vê** (um token `role:manager`
de departamentos continua restrito). `visibility_mode` não se aplica. Na dimensão `lead` (sem setor) o token vê como hoje.

### 2.3 Como as ferramentas aplicam
- Listas e contagens filtram **na consulta** (`filtros.ts`), nunca depois da página.
- Leitura e escrita por id conferem a conversa **antes** de qualquer efeito; fora do alcance → o mesmo erro de
  inexistente (`conversation_not_found`, ou o equivalente da ferramenta).
- Os handlers compartilhados com o REST recebem o ator por parâmetro; no caminho de sessão nada muda.
- `crm_assign_conversation` com token de papel abaixo de `manager` segue a regra B (`lib/visibilidade`, T5c-2) (Q-4).

### 2.4 Inventário preliminar (a T0 confirma chamada a chamada)
| Grupo | Ferramentas | O que aplica |
|---|---|---|
| Conversa direta | `crm_list_conversations`, `crm_get_conversation`, `crm_get_conversation_history`, `crm_send_whatsapp_message`, `crm_request_human_handoff`, `crm_assign_conversation`, `crm_manage_tags` (alvo conversa), `crm_resume_ai_attendance` | filtro ou guarda por id |
| Fila | `crm_get_queue_status` | contagens e itens só do alcance; a `queue_position` de uma conversa visível segue sendo a posição real |
| Por tabela ligada à conversa | casos (`crm_list_human_cases`, `crm_get_human_case`, `crm_add_case_note`, `crm_close_human_case`), follow-ups, `crm_list_at_risk_leads`, `crm_close_demand`, agendamentos | guarda pela conversa da linha; sem conversa: Q-5 |
| Contato e lead | `crm_get_contact`, `crm_search_contacts`, `crm_get_lead`, `crm_list_leads` | esconder resumo de conversa e atividade conversacional fora do alcance (RF-17) |
| A medir na T0 | `crm_list_automation_runs`, `crm_list_webhook_source_events`, `crm_list_privacy_requests`, memória e propostas de evolução | podem carregar texto de conversa; **não medido** |
| Sem conversa (lido) | funis, etapas, etiquetas, modelos, produtos, tipos de atendimento, horários livres | nada |
| Agregado de equipe | `crm_list_available_attendants`, `crm_list_team_members` | nada: a carga precisa contar todos os setores (mesma exceção de `attendants/availability`) |

Defeito vizinho, lido: `crm_list_conversations` filtra `contact_id` **depois** da página (`conversations.ts`), o que
devolve página curta. O filtro de setor não pode repetir o padrão; consertar o `contact_id` é issue própria.

## 3. Proposta de schema 🔒
```sql
alter table public.api_tokens
  add column if not exists department_scope text not null default 'departments'
  check (department_scope in ('organization','departments'));
-- chave para a FK composta
create unique index if not exists uq_api_tokens_id_org on public.api_tokens (id, organization_id);

create table if not exists public.api_token_departments (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  api_token_id  uuid not null,
  department_id uuid not null,
  primary key (api_token_id, department_id),
  foreign key (api_token_id, organization_id) references public.api_tokens (id, organization_id) on delete cascade,
  foreign key (department_id, organization_id) references public.departments (id, organization_id) on delete cascade
);

-- vínculos: a sessão do admin SÓ LÊ
alter table public.api_token_departments enable row level security;
drop policy if exists api_token_departments_admin_le on public.api_token_departments;
create policy api_token_departments_admin_le on public.api_token_departments for select
  using (public.fn_role_at_least(organization_id, 'admin') or public.fn_is_platform_admin());
revoke all on public.api_token_departments from public, anon, authenticated;
grant select on public.api_token_departments to authenticated;
grant all on public.api_token_departments to service_role;

-- api_tokens: a sessão continua criando e revogando, mas NÃO escreve department_scope
revoke insert, update on public.api_tokens from anon, authenticated;
grant insert (id, organization_id, created_by, name, prefix, token_hash, scopes, last_used_at, last_used_ip,
              expires_at, revoked_at, revoked_by, created_at, updated_at),
      update (id, organization_id, created_by, name, prefix, token_hash, scopes, last_used_at, last_used_ip,
              expires_at, revoked_at, revoked_by, created_at, updated_at)
  on public.api_tokens to authenticated;

-- criação em UMA transação; só o servidor executa
create or replace function public.fn_criar_api_token(
  p_organization_id uuid, p_created_by uuid, p_name text, p_prefix text, p_token_hash bytea,
  p_scopes jsonb, p_expires_at timestamptz, p_department_scope text, p_department_ids uuid[]
) returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid;
begin
  if p_department_scope = 'organization' and coalesce(cardinality(p_department_ids), 0) > 0 then
    raise exception 'token da empresa inteira não leva departamento' using errcode = '22023';
  end if;
  insert into public.api_tokens
    (organization_id, created_by, name, prefix, token_hash, scopes, expires_at, department_scope)
  values
    (p_organization_id, p_created_by, p_name, p_prefix, p_token_hash, p_scopes, p_expires_at, p_department_scope)
  returning id into v_id;
  insert into public.api_token_departments (organization_id, api_token_id, department_id)
    select p_organization_id, v_id, d from unnest(coalesce(p_department_ids, '{}'::uuid[])) as d group by d;
  return v_id;
end $$;
revoke execute on function public.fn_criar_api_token(uuid, uuid, text, text, bytea, jsonb, timestamptz, text, uuid[])
  from public, anon, authenticated;
grant execute on function public.fn_criar_api_token(uuid, uuid, text, text, bytea, jsonb, timestamptz, text, uuid[])
  to service_role;
```
- **Coluna explícita, não "sem linhas = tudo":** apagar o último departamento de um token o deixa vendo só o sem setor,
  nunca a empresa inteira.
- **Padrão `departments`**, inclusive para as linhas existentes (Q-1).
- **O alcance só é escrito pelo servidor.** `api_tokens_admin_only` deixa o `admin` escrever pela sessão; sem a trava, o
  alcance mudaria sem audit, contra Q-3 e RF-9. O grant por coluna deixa de fora só `department_scope`, então as rotas
  atuais (criar e revogar com a sessão) e uma imagem anterior em rollback seguem funcionando, criando token restrito.
  Por ser grant por coluna, **coluna nova em `api_tokens` precisa entrar nele** se a sessão for escrevê-la.
- **A função é `security invoker`**: quem a executa é o `service_role`, que não precisa de elevação.
- Migration com número livre na hora, apêndice idempotente no `baseline.sql`, `MANIFEST.md`, `database.types.ts`.

### Alternativas recusadas
| Alternativa | Por que não |
|---|---|
| Alcance dentro de `scopes` | sem FK; departamento apagado vira id morto; qualquer texto é aceito |
| Token herda os setores de `created_by` | quem cria não é quem opera; muda sozinho quando o `admin` muda |
| Um departamento só por token | integração que atende dois setores precisaria de dois tokens |

## 4. API e tela
- `POST /settings/api-tokens` ganha `department_scope` e `department_ids`. Omitidos → `departments` vazio (RF-2).
  Departamento de outra organização → 422 sem criar. `GET` devolve os dois campos.
- Configurações › API tokens: escolha obrigatória, sem opção pré-marcada; a lista mostra o alcance de cada token.
- O controle do isolamento (T6b) avisa quantos tokens ativos ficarão restritos.
- Criação de token e vínculos em **uma transação** (`fn_criar_api_token`, §3), para não nascer token com alcance pela metade.
  A rota mantém o `requireRole('admin')` e o `requireSupportWrite`, resolve a organização pelo cookie e o `created_by` pelo
  usuário (nunca pelo body) e chama a função com o client admin. Sem a chave de serviço, responde erro e nada é criado.

## 5. Living System Checklist
| Pergunta | Resposta |
|---|---|
| Entrada e saída | formulário de token → `api_token_departments` → ator em `createMcpServer` |
| Log | `token.created` com alcance; `api_audit_log` das chamadas MCP, com a recusa como falha |
| Tela | Configurações › API tokens (porta já existente) |
| Anti-morte | `McpContext.visibilidade` obrigatório; varredura com teto `mcp` em 0 |
| Laço de retorno | recusa aparece no audit da ferramenta; o `admin` revoga e recria com o alcance certo |
| Mapa vivo | `expediente-e-setor.architecture.json`: peças token e vínculo, ≥2 arestas cada |

## 6. Riscos
| # | Risco | Resposta |
|---|---|---|
| R-1 | Integração externa passa a ver menos ao ligar o isolamento | aviso na T6b, fragmento, contrato 14 atualizado |
| R-2 | Ferramenta nova esquece o filtro | varredura de AST + teste que exige classificação de toda tool |
| R-3 | O inventário do §2.4 está incompleto | T0 antes do código |
| R-4 | `lead` visível com atividade de conversa alheia | a atividade conversacional exige a visibilidade do lead **e** da conversa (Pergunta 5 da #67, respondida) |
