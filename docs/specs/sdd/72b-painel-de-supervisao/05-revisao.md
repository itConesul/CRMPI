# 05 — Revisão e aprovação

## Decisões já tomadas (da #72)
| Data | Decisão | Fonte |
|---|---|---|
| 2026-11-13 | Sem coluna `chat_status`; estado continua em `conversations.status` | #72, comentário do dono do produto |
| 2026-11-13 | Sessões de atendimento derivadas; `attendance_sessions` só com proposta de schema | idem |
| 2026-11-13 | Painel por RPC `SECURITY INVOKER` + Realtime, com porta em `lib/navigation/registry.ts` | idem |
| 2026-12-08 | Duas specs: A (abas e etiquetas) e B (painel de supervisão) | #72, spec A (D1) |
| 2026-12-08 | O painel precisa respeitar o alcance do gerente por unidade | `72-ciclo-de-vida-e-etiquetas/README.md` |
| 2026-12-14 | **Q-7: Opção A.** Uma função de leitura `fn_painel_supervisao` (`SECURITY INVOKER`), sem tabela, coluna nem índice. A T0 está liberada quanto ao schema (comentário na #72 postado), mas depende de Q-2 a Q-5 | cMoreiraSul, em conversa de sessão |

## Perguntas abertas
A proposta de cada uma é o que a spec **escreve hoje**; o dono do produto confirma ou troca. Nenhuma foi decidida.

| # | Pergunta | Proposta da spec | Alternativa | Status |
|---|---|---|---|---|
| Q-1 | Quem vê o painel? | `manager` e acima | Também `agent` (só as próprias linhas, RLS) | **aberta** |
| Q-2 | O que é o TME? | Abertura da sessão (`demandas.aberta_em`) até a primeira resposta **de pessoa**; média das sessões abertas hoje com resposta | Média da vida da conversa (`avg_first_response_seconds`); ou incluir a espera atual das sessões ainda sem resposta | **aberta** |
| Q-3 | "Finalizados hoje" | Conversas `closed`/`resolved` cuja `status_changed_at` é de hoje, no fuso da organização. **Limite:** arquivar no mesmo dia tira a conversa da conta | Contar por `demandas.fechada_em` (independe do arquivamento; **não verifiquei** se "Finalizar" o preenche) | **aberta** |
| Q-4 | "Online" | `attendant_availability.is_available` (o cron desliga após 15 min sem heartbeat) | Considerar também `last_heartbeat_at` recente, em minutos configuráveis | **aberta** |
| Q-5 | Quem aparece na tabela | Toda pessoa `agent`+ no alcance de quem vê, mesmo sem conversa | Só quem tem conversa ou está Online | **aberta** |
| Q-6 | Atualização ao vivo | Realtime em `conversations` (já publicada) + refetch de 30 s para presença e TME; **publicação não muda** | Publicar `attendant_availability` e `demandas` (muda o schema) | **aberta** |
| **Q-7** | **Schema: a função de leitura `fn_painel_supervisao`** | **Opção A:** uma função `SECURITY INVOKER`, sem tabela, coluna nem índice (design §2). É a que a #72 decidiu | **Opção B:** nenhuma função; contadores por `count` como a rota de contadores e TME calculado em TypeScript lendo linhas. Sem aprovação de schema, mais lento e com lógica fora do banco | **decidida em 2026-12-14: Opção A** (cMoreiraSul); aprovação registrada na #72 |
| Q-8 | Os contadores levam à caixa de entrada | Sim, link para a aba correspondente (acréscimo de escopo) | Números sem link | **aberta** |

## Riscos que a spec declara
1. **TME depende de janela de tempo, não de vínculo.** A resposta humana não carrega `demanda_id`; um bug na janela mistura sessões. CA-05, CA-06 e as sabotagens existem por isso.
2. **"Online" mente sem o #310.** Ver design §2.
3. **Alcance por unidade/departamento não foi verificado** em `fn_can_view_conversation`. O CA-10 é a prova; se ele falhar, a spec volta para o design em vez de a tela esconder o furo.
4. **Custo da função em volume.** Sem índice novo nesta spec; se o `EXPLAIN` da T0 reprovar, para e volta aqui.

## Comentários de review
| Data | Revisor | Comentário | Resolução |
|---|---|---|---|

## Aprovação
- [ ] **Aprovada por:** ______ em ______ — implementação liberada
- [x] **Aprovação de schema (Q-7), Opção A**, por cMoreiraSul em 2026-12-14 (decisão dada em sessão)
- [x] **Comentário de aprovação postado na #72**: https://github.com/itConesul/CRMPI/issues/72#issuecomment-7702953744 (2026-12-14, a pedido de cMoreiraSul). A regra de schema da #72 está cumprida para a Opção A
- [ ] Q-1 a Q-6 e Q-8 seguem **abertas**; a Opção A não as decide. A função só fica final depois de Q-2 a Q-5, porque elas definem o que ela calcula
