# 04 — Tarefas

| # | Tarefa | 🔒 | PR | Feito |
|---|---|---|---|---|
| T0 | Medir chamada a chamada o inventário de `02-design.md` §2.4, incluindo as "não medidas" e as leituras de `crm_lead_activities` | | 1 | [ ] |
| T1 | Migration, baseline, MANIFEST, tipos, invariantes; o token efêmero do runtime (`lib/ai/runtime/mcp_token.ts`) passa a informar `department_scope = 'departments'` no insert, em vez de herdar o padrão da coluna | 🔒 | 1 | [ ] |
| T2 | Ator `token` em `lib/visibilidade`; `McpContext.visibilidade`; os três construtores | | 2 | [ ] |
| T3 | Ferramentas de conversa direta e fila (um commit por ferramenta) | | 2 | [ ] |
| T4 | Ferramentas por tabela ligada à conversa, contato e lead | | 3 | [ ] |
| T5 | Rota de API tokens; audit | | 4 | [ ] |
| T6 | Varredura: teto `mcp` em 0; classificação obrigatória de tool; contrato 14; mapa vivo; jornada; fragmento `capacidade_nova` | | 4 | [ ] |
| T7 | Tela de API tokens (escolha do alcance) e dicionários. **Depois da T4b da #67**, junto da T6b | | 5 | [ ] |

**Ordem:** T0 → T1 → T2 → T3 → T4 → T5 → T6. A T7 não segura a T4b: a API já aceita `department_scope` e o padrão é o restrito.
O isolamento só pode ser ligado para clientes depois de T0 a T6. O CA-11 é provado na T7 e não faz parte dessa condição.
**Depende de:** T3.4 (na `develop`). A Pergunta 5 da #67, de que a T4 dependia, está respondida: a atividade conversacional exige a visibilidade do lead **e** da conversa.
