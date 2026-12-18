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
4. **Custo da função em volume — medido na T0 (#333); a decisão de volume está escrita abaixo.** Massa sintética descartável (transação com rollback), Postgres 15 local no Docker/Windows, gerente com RLS. O papel `authenticated` tem `statement_timeout = 8s` (conferido em `pg_roles.rolconfig` do banco local; é o padrão do Supabase).

   | Conversas na organização | Função inteira, como gerente | Sem RLS (superusuário) |
   |---|---|---|
   | 3 000 (606 sessões hoje) | **4,2 a 4,5 s** (2 chamadas) | não medido |
   | 30 000 (6 006 sessões hoje) | **41 a 47 s** (5 chamadas) | 0,19 s |

   **Causa isolada.** A política de leitura é uma só, `conversations_select` = `fn_can_view_conversation(...)`, avaliada **por linha**. Dentro dela o custo está em `fn_user_role_in_org(p_org)`: 30 000 chamadas custam **16,8 s** (0,56 ms cada) dos 22,3 s que a `fn_can_view_conversation` inteira gasta (75%). O resto é barato: a consulta em `user_organizations` leva 0,16 s para 30 000 chamadas; `fn_is_platform_admin`, 0,17 s; `fn_unit_access_on`, 0,16 s. O que pesa é `fn_support_context()` (0,27 ms por chamada dentro de outra função), e ele é **chamado duas vezes por `fn_user_role_in_org`**: o corpo faz `from (select public.fn_support_context() s) c` e referencia `s` duas vezes, e o planejador achata o subselect e duplica a chamada. Prova: o corpo copiado numa função de teste custa 16,7 s; com `offset 0` no subselect, 8,5 s (metade).

   **Correção testada, não aplicada.** Trocar o corpo de `fn_user_role_in_org` por (a) `offset 0` no subselect e (b) um atalho que só chama `fn_support_context()` quando o usuário tem uma sessão de suporte aberta (`exists` em `platform_support_sessions`) devolve o **mesmo resultado** e custa **0,34 s** por 30 000 chamadas (50 vezes menos). Aplicada numa transação com rollback: `count(*)` de 30 000 conversas **24,9 s → 6,7 s**; a função do painel **43 s → 19 s** (30 000) e **4,3 s → 2,1 s** (3 000). **Em 30 000 ainda passaria dos 8 s**: sobra custo na política (cerca de 0,2 ms por linha fora do `fn_user_role_in_org`) e nas leituras de `messages` e `demandas`, que eu não isolei.

   **Isto é proposta de schema** (muda uma função que toda a RLS de acesso usa). Pela regra da #72 ela precisa de proposta na #72 e aprovação do dono antes de qualquer migration. O plano está na #332 e na #72. **Não está neste PR.**

   **Volume que o painel suporta — limite provisório, decidido pelo dono na #72 em 2026-12-15 (21:17), depois de medir com o interruptor de acesso por unidade ligado e a matriz do piloto:**
   - **Interruptor ligado: até 4 000 conversas** por organização (decisão do dono de 2026-12-18, #72; as 5 000 de 2026-12-15 ficaram perto do timeout e foram substituídas, e o piloto só é liberado nesse volume depois de medir painel e caixa com a matriz do piloto, com margem). A medição abaixo é a de 2026-12-15 em 5 000. Medido com o corpo por `left join` (migration 0277): 7,3 s em 5 000 e 20,1 s em 12 000 (o corpo anterior: 10,8 s e 25,4 s). Em 5 000 a margem para os 8 s é pequena; uma VPS mais lenta que a máquina de medição (Docker no Windows) pode passar.
   - **Medição em 4 000 conversas (2026-12-18, `scripts/medir-painel-em-volume.sh`, 3 repetições, matriz do piloto: 2 unidades, gerente só da unidade A, 20 agentes, Postgres 15 no Docker/Windows, `statement_timeout` 8 s).** Corpo em vigor (`left join`, 0277 e 0275): **interruptor ligado, gerente: painel 5,8 s; caixa (fila, automático, em atendimento) 5,2 a 5,3 s como gerente e 5,1 s como agente.** Interruptor desligado: painel 2,2 s, caixa 1,6 s. Margem para os 8 s com o interruptor ligado: cerca de 2,2 s no painel (27%) e 2,7 s na caixa (34%). O corpo anterior à 0275 e à 0277 estoura os 8 s nas duas telas. **Ressalvas:** só as migrations 0273 e 0274 foram aplicadas dentro da medição (as 0276 a 0279 não), o gerente de duas unidades e o `viewer` não foram medidos, e uma VPS mais lenta que esta máquina come a margem. **Se esta margem basta é decisão do dono** (#72, 2026-12-18: "medir ... com margem"); o texto acima só informa o número.
   - **Interruptor desligado: até 12 000 conversas.** Medido: 3,0 s em 5 000 e 6,2 s em 12 000.
   - **O limite só sobe depois de medir de novo.** O ponto de 10 000 é interpolação, não medição. A causa do custo que sobra com o interruptor ligado (a política de `contacts`) é hipótese, e a investigação é a segunda frente da #332.
   - **Contato invisível conta como "sem trava".** Se quem chama não enxergasse o contato da conversa, a conta trataria a conversa como sem `force_human` e sem bloqueio, o mesmo que `comando_da_conversa(c)` sempre fez. Medido, o caso não ocorre hoje (`fn_can_view_contact` libera o contato a quem vê qualquer conversa dele), e `tests/invariants/painel-supervisao-left-join.test.ts` reprova se uma regra futura separar as duas visibilidades.
   - **Acima disso:** a chamada estoura o `statement_timeout`. O painel **não mostra número parcial nem zero**: a rota devolve erro no mesmo formato das demais e a tela mostra o estado de erro com "tentar de novo" (RNF-04). Ele falha à vista em vez de mentir. A T1 e a T2 tratam e provam o timeout (critério novo a entrar na T1).
   - **Refetch a cada 30 s:** com a chamada perto do limite, ela se repete sem terminar. A T2 não empilha chamadas: uma só em voo por vez (a medir na T2).

   **Por que a T1 depende disto.** O revisor pediu que a T1 só comece com a #332 resolvida, ou com a causa isolada e o plano registrado. A causa está isolada e o plano está acima; a aprovação do plano é do dono.

## Comentários de review
| Data | Revisor | Comentário | Resolução |
|---|---|---|---|
| 2026-12-14 | Sciuba (#333) | Pede mudanças: o `statement_timeout` de 8 s do `authenticated` faz o painel não carregar com 30 000 conversas (41 s); pede (a) #332 resolvida ou a causa isolada e o plano na #72, (b) medição como gerente em 3 000 e 30 000, (c) a decisão de volume no `05-revisao.md`; nota menor: dizer que a lista de operadores sem recorte por unidade é intencional | (a) causa isolada e plano testado, no risco 4 abaixo e na #332/#72 (aprovação do plano é do dono); (b) medido em 3 000 (4,2 a 4,5 s) e 30 000 (41 a 47 s); (c) volume proposto no risco 4, a confirmar pelo dono; nota menor: parágrafo em `02-design.md`, Operadores |
| 2026-12-14 | Sciuba | A aprovação de schema da Q-7 foi dada pelo próprio autor; a #72 pede a do dono do produto, e o texto deve dizer isso. A spec segue em rascunho com Q-1 a Q-6 e Q-8 abertas | Texto corrigido neste arquivo: a Q-7 consta como proposta aceita pelo autor, **aguardando o dono**. As demais perguntas seguem abertas |

## Aprovação
- [x] **Aprovação de schema (Q-7), Opção A, pelo dono do produto** (Sciuba, 2026-12-14): https://github.com/itConesul/CRMPI/issues/72#issuecomment-7704442558. A regra da #72 está cumprida. O aceite anterior do autor (cMoreiraSul), registrado em https://github.com/itConesul/CRMPI/issues/72#issuecomment-7702953744, valia só como proposta e foi substituído por esta
- [x] **Q-1 a Q-6 e Q-8 decididas** pelo dono, no mesmo comentário: a proposta da spec foi aceita em todas
- [x] **Aprovada por:** Sciuba (dono do produto), em 2026-12-14 — implementação liberada, começando pela T0 (a decisão e a aprovação do PR #325 estão no comentário acima e na revisão do #325)

## Decisões do dono de 2026-12-16 (decisões transversais)
| Data | Decisão | Fonte |
|---|---|---|
| 2026-12-16 | RF-05: o TME conta no expediente (o da organização, até existir o do departamento), com o tempo corrido ao lado (CA-16) | DECISÃO DO DONO · 2026-12-16 · #72 (DT-03) |
| 2026-12-16 | RF-09: o alcance do gerente é a sua **unidade** (CA-17) | DECISÃO DO DONO · 2026-12-16 · #72 (DT-04) |
| 2026-12-18 | **Hierarquia obrigatória para liberar o piloto:** `unit_access` e `department_isolation` ativos e validados em conjunto (2 unidades com departamentos distintos; administrador, gerente e atendente; listagens e consulta direta por ID, inclusive os agendamentos do #348). Com pendência de isolamento a trava de ativação permanece | DECISÃO DO DONO · 2026-12-18 · #72 (https://github.com/itConesul/CRMPI/issues/72#issuecomment-7851026276) |
| 2026-12-18 | **Aceite de desempenho do piloto:** p95 de até 6 s no painel e na caixa (reserva de 2 s para o timeout de 8 s), medido com a versão final das migrations, em ambiente representativo, com gerente de uma e de duas unidades e a caixa como atendente. As medições de 5,8 s e 5,1–5,3 s em 4 000 são evidência inicial. Acima do limite: erro explicado, sem número parcial | DECISÃO DO DONO · 2026-12-18 · #72 (https://github.com/itConesul/CRMPI/issues/72#issuecomment-7851292379, item 2) |
| 2026-12-18 | **Correção B:** PR próprio; função recebe o id da conversa, verifica o alcance de quem chama e devolve só `force_human` e `is_blocked`; equivalência por papel e isolamento (gerente da outra unidade, `viewer`). Pode seguir em paralelo ao piloto | DECISÃO DO DONO · 2026-12-18 · #72 (https://github.com/itConesul/CRMPI/issues/72#issuecomment-7851292379, item 1) |
| 2026-12-18 | **TME no expediente (CA-16):** no piloto o TME corrido segue, identificado como tal. Para o CA-16: interseção entre (abertura da sessão → primeira resposta humana) e o expediente do **setor da sessão**, no fuso da organização. O desenho define feriados e setor sem expediente | DECISÃO DO DONO · 2026-12-18 · #72 (https://github.com/itConesul/CRMPI/issues/72#issuecomment-7851292379, item 3) |
| 2026-12-18 | **Quem vê a Supervisão:** Q-1 mantida (`manager` e acima, dentro do alcance); DT-04 alinhada; CA-17 comprova gerente de uma unidade, de duas e atendente por URL direta | DECISÃO DO DONO · 2026-12-18 · #72 (https://github.com/itConesul/CRMPI/issues/72#issuecomment-7851292379, item 5) |
| 2026-12-18 | **Navegação:** Supervisão fica no hub de Análise e no ⌘K durante o piloto; menu lateral só medindo antes a altura de 900 px | DECISÃO DO DONO · 2026-12-18 · #72 (https://github.com/itConesul/CRMPI/issues/72#issuecomment-7851292379, item 6) |
| 2026-12-18 | **CA-18 separado do aceite do piloto:** 30 000 conversas, p95 do painel < 3 s, com os dois controles ativos; só atendida após medição nesse volume; a correção B é candidata e seu efeito no painel precisa ser medido | DECISÃO DO DONO · 2026-12-18 · #72 (https://github.com/itConesul/CRMPI/issues/72#issuecomment-7851292379, item 4) |
| 2026-12-18 | RNF-05: limite provisório do piloto passa a **4 000 conversas por organização** com o acesso por unidade ligado (era 5 000); acima do limite do painel segue o erro explicado, sem número parcial. A meta de **30 000 conversas com p95 < 3 s, com o acesso por unidade ligado, é mantida e continua aberta até ser comprovada por medição nesse volume** (CA-18) | DECISÃO DO DONO · 2026-12-18 · #72 (https://github.com/itConesul/CRMPI/issues/72#issuecomment-7850257309) |
| 2026-12-16 | RNF-05: meta de 30 000 conversas com p95 < 3 s. O limite provisório de 2026-12-15 (5 000 com o interruptor ligado, 12 000 desligado) **continua valendo** até a segunda frente da #332; a spec só é concluída ao atingir a meta (CA-18) | DECISÃO DO DONO · 2026-12-16 · #72 (EP-02) |
