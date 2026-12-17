# 05 — Revisão e aprovação

## Decisões
| Data | Pergunta / mudança | Decisão | Quem |
|---|---|---|---|
| 2026-12-08 | D1: uma spec ou duas | Duas: A (esta) e B (painel de supervisão) | cMoreiraSul |
| 2026-12-08 | D2: a aba Fila segue o comando ou o status | Comando, como hoje. **Difere da tabela da #72** (Fila = `open`, `pending`): o código deixou o status porque contava como espera o que o automático atendia (comentário em `InboxLayout.tsx`) | cMoreiraSul (a confirmar pelo dono do produto) |
| 2026-12-08 | D3: as quatro abas do texto substituem as atuais ou se somam | Somam: entram Em atendimento e Arquivadas; Fechadas vira Finalizadas | cMoreiraSul (a confirmar pelo dono do produto) |
| 2026-12-08 | Q-1: o que é "Em atendimento" | Quem tem dono, sem as finalizadas; o automático fica na aba própria. **Difere da tabela da #72** (`claimed`) | cMoreiraSul (a confirmar) |
| 2026-12-08 | Q-2: botão de arquivar (acréscimo de escopo) | Entra, só em conversa finalizada | cMoreiraSul (a confirmar) |
| 2026-12-08 | Q-3: quem edita o vocabulário (acréscimo de escopo) | `manager`+, em Configurações › Atendimento | cMoreiraSul (a confirmar) |
| 2026-12-08 | Q-4: etiquetas da conversa na lista | Entram, junto das do contato | cMoreiraSul |
| 2026-12-08 | Q-5: retorno do cliente com o automático no ar | Aba Automático atende o aceite (2) | cMoreiraSul (a confirmar) |
| 2026-12-08 | Q-6: agente com visão restrita | Vê a aba Em atendimento | cMoreiraSul |
| 2026-12-08 | A conversa que o cliente reabre mantém o dono anterior? | Não: volta sem dono, no mesmo departamento, como o produto já faz. CA-08 e T3 passam a vigiar | cMoreiraSul |
| 2026-12-08 | Emenda 1: sete abas não cabem numa linha (review do #289 e medição da T2) | Quebram em duas linhas, todas à vista (RNF-03, CA-16, T2b) | cMoreiraSul |

## Comentários de review
| Data | Revisor | Comentário | Resolução |
|---|---|---|---|

## Aprovação
- [ ] **Aprovada por:** ______ em ______ — implementação liberada

## Decisões do dono de 2026-12-16 (decisões transversais)
| Data | Pergunta / mudança | Decisão | Quem |
|---|---|---|---|
| 2026-12-16 | Critério para `concluida` | Só com a tela provada por e2e (DT-06) | DECISÃO DO DONO · 2026-12-16 · #72 |
| 2026-12-16 | Q-5 e conversas sob IA | Confirmadas pela DT-07: a conversa sob IA fica na aba Automático e nunca some da lista; a IA está fora da Fase 1 | DECISÃO DO DONO · 2026-12-16 · #72 |
