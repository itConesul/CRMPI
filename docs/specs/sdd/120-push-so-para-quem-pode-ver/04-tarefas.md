# 04 — Tarefas

Pequenas, na ordem em que serão implementadas; cada uma deixa o repo verde. **Só começam depois que o estado do
`README.md` for `aprovada`.** Nenhuma toca schema, RLS, API pública ou tela. Duas fases, dois PRs (Q-2): **Fase A** (T0 a T3, T6)
não usa a visibilidade; **Fase B** (T4, T5) usa o código da T3.4, já na `develop` (#160).

| # | Fase | Tarefa | Cobre | Prova | Feito |
|---|---|---|---|---|---|
| T0 | A | **Sondar** se um receiver HTTPS local faz o papel do serviço de push (certificado confiável para o processo do app, e `host:porta` em `PUSH_ENDPOINT_HOSTS_EXTRA`). **Sonda descartável**, não commitada; o resultado vai para `05-revisao.md`. **Se falhar, CA-6 sai** e fica registrada como NÃO PROVADO | CA-6 | resultado em `05-revisao.md` | [x] sonda de 2026-12-02 (`05-revisao.md`) |
| T1 | A | **Testes vermelhos primeiro:** `destinatarios.test.ts` (5 assinantes, revogado, falha fechada), `web_push.test.ts` (já existe: migrar o caso do destino recusado e ampliar, CA-9) e os casos de `lead.*` do handler (CA-8), emissor da menção, revogação e o ajuste de `push.handler.test.ts:98`. Ver cada um vermelho **pelo motivo certo** | CA-1 a CA-5, CA-8, CA-9 | os testes | [x] #189 (25 casos vermelhos), #191 (19) |
| T2 | A | `lib/notifications/destinatarios.ts` e `enviarPushAosAssinantes` (**some** o envio que aceita só a organização; `enviarPushAoUsuario` passa a conferir membro ativo; **a conferência de destino do #165 vai para `enviarPushAosAssinantes`**; migrar o mock de `push.handler.test.ts`). O handler usa os dois. Verde; sabotagem | RF-1 (ativos), RF-3, RF-5, RF-8, RNF-1, RNF-2 | CA-1, CA-5, CA-7, CA-8, CA-9 | [x] #189 |
| T3 | A | Revogação apaga as inscrições do usuário **na organização, com o client admin** (organização do cookie, usuário do caminho); emissor da menção lê `role` e ignora quem não é `agent`+; consumidor repete a checagem | RF-2 (papel), RF-4, RF-7 | CA-2, CA-3, CA-4 | [x] #189 |
| T4 | B | **Sobre `lib/visibilidade/` (#160):** `destinatariosDeMensagem` e `podeReceberMencao` passam a usar `carregarContexto`, `carregarAtores` e `podeVerConversa`; menção sem `conversation_id` falha fechada (Q-4) | RF-1, RF-2, RF-5, RF-6 | CA-1, CA-2, CA-5 | [x] #191 |
| T5 | B | e2e com receiver HTTPS real, com o `host:porta` dele em `PUSH_ENDPOINT_HOSTS_EXTRA` (**só se a T0 passou**): o endpoint do revogado e do que não vê **não** recebem | CA-6 | `tests/e2e/push-so-para-quem-pode-ver.spec.ts` | [x] #199 |
| T6 | A | **Fragmento `.changes/`** `nada_mudou` + `corrigido` (precedente #147), declarando **quem deixa de receber** (revogados; e, na Fase B, quem não vê a conversa). Um fragmento por PR | DoD 17, R-2 | `pnpm release:conferir` | [x] #189, #191 |
| T7 | A+B | Mapa vivo: aresta "decide destinatário" com ≥2 arestas em `docs/architecture/` (DoD 13); `docs/index.md` se houver doc novo | DoD 13 | `tests/unit/mapas-de-arquitetura.test.ts` | [x] #189, #191 |
| T8 | — | Bookkeeping da spec (caixas e "Evidência" de `03-testes.md`), em PR próprio **depois do merge** | — | — | [ ] |

**Ordem:** T0 → T1 → T2 → T3 → T6 (PR da Fase A) → T4 → T5 → T7 → T8. A T1 vem antes de qualquer
código: o teste vermelho é o que prova que a mudança vigia o defeito.

**Depois desta spec:** a **T3.5** da #67 (aplicar a decisão nas rotas de pessoa) só começa depois da Fase B, por decisão do dono
(Q-5 do review do PR #153).

**Fora das tarefas, por decisão:** o SSRF do `endpoint` da inscrição (Q-6: tratado em particular, antes do merge), qualquer regra de produto nova de
"quem deve ser avisado" (RF-6), e a notificação dentro do app (passa pela RLS).
