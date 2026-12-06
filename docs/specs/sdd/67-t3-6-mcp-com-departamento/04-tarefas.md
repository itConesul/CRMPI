# 04 — Tarefas

| # | Tarefa | 🔒 | PR | Feito |
|---|---|---|---|---|
| T0 | Medir chamada a chamada o inventário de `02-design.md` §2.4, incluindo as "não medidas" e as leituras de `crm_lead_activities` | | 1 | [x] (`06-inventario-t0.md`) |
| T1 | Migration (colunas, vínculos, RLS, grants e `fn_criar_api_token`, `02-design.md` §3), baseline, MANIFEST, tipos, invariantes (CA-9); o token efêmero do runtime (`lib/ai/runtime/mcp_token.ts`) passa a informar `department_scope = 'departments'` no insert, em vez de herdar o padrão da coluna | 🔒 | 1 | [x] |
| T2 | Ator `token` em `lib/visibilidade`; `McpContext.visibilidade`; os três construtores | | 2 | [x] (#235) |
| T3 | Ferramentas de conversa direta e fila (um commit por ferramenta); cria a spec `e2e` de CA-1 e CA-2 e a põe no CI | | 2 | [x] (#237) |
| T4 | Ferramentas por tabela ligada à conversa, contato e lead; casos delas na spec `e2e`. **`crm_book_appointment` não é "escolhe a conversa" (grupo C do `06-inventario-t0.md`):** medido em 2026-12-04 por leitura, a ferramenta MCP não passa `conversation_id` e o handler (`agenda/agendamentos/_handler.ts`) grava `booking?.boundary.conversation_id ?? input.conversation_id ?? null`; `booking` só existe para Google Meet no runtime do agente (que já confere o contato). Para token externo o compromisso nasce **sem conversa**: aplicar a Q-5 a esse caso, e não uma guarda de conversa escolhida. **`crm_schedule_followup`, medido em 2026-12-04 por leitura (nada executado):** (1) sem retorno vivo, `criaRetornoDbSupabase.insere` (`lib/followup/retorno-crm.ts`) chama `beginServiceAtOrigin` só com o contato, e `fn_service_begin` escolhe a conversa não-grupo de mensagem mais recente; (2) essa chamada já grava: pode reabrir conversa encerrada, avançar a revisão do atendimento ou criar uma conversa, então a guarda do token vem **antes** dela (dentro de um turno do agente a fronteira é herdada e nada disso acontece); (3) com retorno vivo, a recusa `ja_existe_retorno` devolve `retorno_existente` (id, quando, motivo) sem olhar a conversa, e precisa do mesmo filtro | | 3 | [x] (#238) |
| T5 | Rota de API tokens criando por `fn_criar_api_token`; audit | | 4 | [x] (#234) |
| T6 | Varredura: teto `mcp` em 0; classificação obrigatória de tool; contrato 14; mapa vivo; jornada; fragmento `capacidade_nova` | | 4 | [x] (#239, #240) |
| T7 | Tela de API tokens (escolha do alcance) e dicionários. **Depois da T4b da #67**, junto da T6b | | 5 | [x] (este PR) |

**Ordem:** T0 → T1 → T2 → T3 → T4 → T5 → T6. A T7 não segura a T4b: a API já aceita `department_scope` e o padrão é o restrito.
O isolamento só pode ser ligado para clientes depois de T0 a T6. O CA-11 é provado na T7 e não faz parte dessa condição.
**Depende de:** T3.4 (na `develop`). A Pergunta 5 da #67, de que a T4 dependia, está respondida: a atividade conversacional exige a visibilidade do lead **e** da conversa.
