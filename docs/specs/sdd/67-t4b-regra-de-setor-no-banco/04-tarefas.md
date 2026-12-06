# 04 — Tarefas

Só começa com a spec e o schema aprovados **e** a T3.0 a T3.7 na `develop` (condição da #67), o que inclui a T3.6.

| # | Tarefa | Cobre | PR | Feito |
|---|---|---|---|---|
| T0 | Medir num banco instalado: `pg_policies` de cada tabela do §4, tabelas novas com texto de conversa, funções `security definer` executáveis por `authenticated`; estado da #103 | RF-7, RF-11 | 1 | [x] (`02-design.md`, "Resultado da T0") |
| T1 | Testes vermelhos primeiro | CA-1, CA-3, CA-6 | 1 | [x] (#242) |
| T2 | Migration da função: assinatura nova, cinco dependentes, remoção da antiga; baseline, MANIFEST, tipos | RF-1 a RF-4, RF-11 | 1 | [x] (#242) |
| T3 | Escrita em `conversations` e `messages`, trigger do setor, `fn_conversation_assign` | RF-5, RF-6, RF-9 | 1 | [x] (#242) |
| T4 | Migration das tabelas do F6 e índices; `fn_google_resolve` passa a conferir a conversa do compromisso (decisão de 2026-12-05) | RF-7, RF-8, RNF-2 | 2 | [x] (#244) |
| T5 | As quatro rotas, um commit cada; revogação de `job_queue` com a troca da rota de agendamento (Q-7) | RF-10, CA-7 | 3 | [ ] |
| T6 | `explain` com volume; mapa vivo; fragmento `capacidade_nova` que diz o que muda no dia da atualização (Q-1); afirmações de estado | RNF-2 | 3 | [ ] |
| T7 | Gatilho da regra B (`02-design.md` §3.1): migration, baseline, MANIFEST e invariante. **Só depois da aprovação do acréscimo** | RF-12, CA-8 | 2 | [x] (#245) |

O isolamento só pode ser ligado depois dos três PRs **e** da T3.6 (T0 a T6). A T8 prova pela tela.
