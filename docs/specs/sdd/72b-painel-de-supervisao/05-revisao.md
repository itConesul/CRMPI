# 05 — Revisão e aprovação

## Decisões já tomadas (da #72)
| Data | Decisão | Fonte |
|---|---|---|
| 2026-11-13 | Sem coluna `chat_status`; estado continua em `conversations.status` | #72, comentário do dono do produto |
| 2026-11-13 | Sessões de atendimento derivadas; `attendance_sessions` só com proposta de schema | idem |
| 2026-11-13 | Painel por RPC `SECURITY INVOKER` + Realtime, com porta em `lib/navigation/registry.ts` | idem |
| 2026-12-08 | Duas specs: A (abas e etiquetas) e B (painel de supervisão) | #72, spec A (D1) |
| 2026-12-08 | O painel precisa respeitar o alcance do gerente por unidade | `72-ciclo-de-vida-e-etiquetas/README.md` |
| 2026-12-14 | **Decisão do dono do produto (Sciuba): Q-7 Opção A aprovada e Q-1 a Q-6 e Q-8 aceitas como a spec propôs.** Função de leitura `fn_painel_supervisao` (`SECURITY INVOKER`), sem tabela, coluna nem índice. Exigências da T0: `search_path` fixo, `revoke execute ... from public, anon`, migration + apêndice no `baseline.sql` + MANIFEST; índice pedido pelo `EXPLAIN` volta à #72 como adendo, com nova aprovação. Substitui o aceite do autor (cMoreiraSul), que valia como proposta | [#72, comentário do dono](https://github.com/itConesul/CRMPI/issues/72#issuecomment-7704442558) |

## Perguntas e decisões
Todas decididas pelo dono do produto em 2026-12-14 ([comentário na #72](https://github.com/itConesul/CRMPI/issues/72#issuecomment-7704442558)): **a proposta da spec foi aceita em cada uma**, sem troca por alternativa.

| # | Pergunta | Proposta da spec | Alternativa | Status |
|---|---|---|---|---|
| Q-1 | Quem vê o painel? | `manager` e acima | Também `agent` (só as próprias linhas, RLS) | **decidida (dono, 2026-12-14): proposta aceita** |
| Q-2 | O que é o TME? | Abertura da sessão (`demandas.aberta_em`) até a primeira resposta **de pessoa**; média das sessões abertas hoje com resposta | Média da vida da conversa (`avg_first_response_seconds`); ou incluir a espera atual das sessões ainda sem resposta | **decidida (dono, 2026-12-14): proposta aceita** |
| Q-3 | "Finalizados hoje" | Conversas `closed`/`resolved` cuja `status_changed_at` é de hoje, no fuso da organização. **Limite:** arquivar no mesmo dia tira a conversa da conta | Contar por `demandas.fechada_em` (independe do arquivamento; **não verifiquei** se "Finalizar" o preenche) | **decidida (dono, 2026-12-14): proposta aceita** |
| Q-4 | "Online" | `attendant_availability.is_available` (o cron desliga após 15 min sem heartbeat) | Considerar também `last_heartbeat_at` recente, em minutos configuráveis | **decidida (dono, 2026-12-14): proposta aceita** |
| Q-5 | Quem aparece na tabela | Toda pessoa `agent`+ no alcance de quem vê, mesmo sem conversa | Só quem tem conversa ou está Online | **decidida (dono, 2026-12-14): proposta aceita** |
| Q-6 | Atualização ao vivo | Realtime em `conversations` (já publicada) + refetch de 30 s para presença e TME; **publicação não muda** | Publicar `attendant_availability` e `demandas` (muda o schema) | **decidida (dono, 2026-12-14): proposta aceita** |
| **Q-7** | **Schema: a função de leitura `fn_painel_supervisao`** | **Opção A:** uma função `SECURITY INVOKER`, sem tabela, coluna nem índice (design §2). É a que a #72 decidiu | **Opção B:** nenhuma função; contadores por `count` como a rota de contadores e TME calculado em TypeScript lendo linhas. Sem aprovação de schema, mais lento e com lógica fora do banco | **decidida (dono, 2026-12-14): Opção A aprovada**, com as exigências da linha de decisão acima |
| Q-8 | Os contadores levam à caixa de entrada | Sim, link para a aba correspondente (acréscimo de escopo) | Números sem link | **decidida (dono, 2026-12-14): proposta aceita** |

## Riscos que a spec declara
1. **TME depende de janela de tempo, não de vínculo.** A resposta humana não carrega `demanda_id`; um bug na janela mistura sessões. CA-05, CA-06 e as sabotagens existem por isso.
2. **"Online" mente sem o #310.** Ver design §2.
3. **Alcance por unidade/departamento não foi verificado** em `fn_can_view_conversation`. O CA-10 é a prova; se ele falhar, a spec volta para o design em vez de a tela esconder o furo.
4. **Custo da função em volume.** Sem índice novo nesta spec; se o `EXPLAIN` da T0 reprovar, para e volta aqui.
   **Medido na T0 (2026-12-14, massa sintética descartável: 30 000 conversas, 6 000 sessões abertas hoje, 12 000 respostas, Postgres 15 local):** a função inteira leva **0,19 s sem RLS** e **41 s como gerente (com RLS)**. O custo está na RLS de `conversations` (a política `conversations_select` chama `fn_can_view_conversation` por linha; ~0,9 ms por linha no total medido; **não isolei qual parte da política pesa**): um `count(*)` simples de conversas como `authenticated` leva 26 s, e é o que o contador `all` da rota de contadores já faz hoje. O painel **herda** esse custo, não o cria. Decisão do autor (cMoreiraSul, opção 1), a confirmar pelo dono do produto na review: seguir assim e tratar a RLS na [#332](https://github.com/itConesul/CRMPI/issues/332); nenhum índice entra por esta spec.

## Comentários de review
| Data | Revisor | Comentário | Resolução |
|---|---|---|---|
| 2026-12-14 | Sciuba | A aprovação de schema da Q-7 foi dada pelo próprio autor; a #72 pede a do dono do produto, e o texto deve dizer isso. A spec segue em rascunho com Q-1 a Q-6 e Q-8 abertas | Texto corrigido neste arquivo: a Q-7 consta como proposta aceita pelo autor, **aguardando o dono**. As demais perguntas seguem abertas |

## Aprovação
- [x] **Aprovação de schema (Q-7), Opção A, pelo dono do produto** (Sciuba, 2026-12-14): https://github.com/itConesul/CRMPI/issues/72#issuecomment-7704442558. A regra da #72 está cumprida. O aceite anterior do autor (cMoreiraSul), registrado em https://github.com/itConesul/CRMPI/issues/72#issuecomment-7702953744, valia só como proposta e foi substituído por esta
- [x] **Q-1 a Q-6 e Q-8 decididas** pelo dono, no mesmo comentário: a proposta da spec foi aceita em todas
- [x] **Aprovada por:** Sciuba (dono do produto), em 2026-12-14 — implementação liberada, começando pela T0 (a decisão e a aprovação do PR #325 estão no comentário acima e na revisão do #325)
