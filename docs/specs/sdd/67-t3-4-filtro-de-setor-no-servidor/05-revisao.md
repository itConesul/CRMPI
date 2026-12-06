# 05 — Revisão e aprovação

## Perguntas (**todas respondidas**, ver "Decisões" abaixo; a tabela guarda a pergunta e a recomendação como foram feitas)

| # | Pergunta | Recomendação desta spec | Por que importa |
|---|---|---|---|
| **Q-1** | O espelho da regra vive em **TypeScript** (com teste de paridade contra o SQL) ou numa **função SQL com usuário explícito** (`fn_..._for(p_user, …)`), chamada por `rpc` com `service_role`? | **TypeScript agora, com a paridade**, porque esta tarefa não tem schema (não é 🔒) e a regra pura testa sem banco. **Reavaliar na T4b**, que já reescreve a função SQL: acrescentar a variante com usuário explícito custa pouco ali e elimina a duplicação (a alternativa é mais DIRC). Se a matriz de paridade se mostrar cara de manter, adianta-se | Duplicar a regra tem fonte da verdade declarada (o SQL) e custo permanente de paridade. A variante SQL tem um *round trip* por decisão e uma migration |
| **Q-2** | A tarefa pede a lista de exceções "vazia e justificada". **Medido:** 58 arquivos com client admin (57 antes de `crm_lead_activities` entrar no conjunto) e 44 com `pg` já cairiam, então a leitura literal é impossível. Aceita a lista **completa e justificada por categoria** (`sistema` e `plataforma` por glob, permanentes; `pessoa`, `mcp` e `indeterminado` por arquivo, com **teto** que só desce)? | **Sim.** É o que "só encolhe" pode significar na prática | Decide o formato da varredura, que é o mecanismo anti-morte da tarefa |
| **Q-3** | **Qual é a chave do interruptor de setor** em `organizations.settings`? A spec da #67 diz só "o valor vive em `organizations.settings`". O TypeScript lê o mesmo valor que a T4b vai pôr no SQL | `settings.department_isolation.enabled` (booleano, **ausente = desligado**), no padrão das chaves irmãs (`visibility_mode`, `routing`, `business_hours`, `branding`, `security`). **Era proposta; virou decisão** (ver "Decisões") | Sem isso o espelho não tem o que ler, e T4b e T3.4 podem escolher nomes diferentes |
| **Q-4** | **Efeito visível ao operador, na T3.5 (não aqui):** hoje as rotas admin que servem pessoa devolvem **tudo da organização** a um `agent`, mesmo em `visibility_mode = own`, porque o client admin ignora a regra. Aplicar a função **corrige** isso e um `agent` em `own` passa a ver menos nessas rotas. É a correção pretendida? | **Sim**, e a T3.5 declara o efeito num fragmento de `.changes/`. **Dono do produto** | É mudança de comportamento para quem hoje depende do vazamento sem saber |
| **Q-5** | O **push** de `message.received` (pergunta P-A da T3.2) vai a todo assinante da organização. Esta spec entrega a decisão **por destinatário, em lote** (`carregarAtores` + `podeVerConversa`), mas **não a aplica**. Confirma que aplicar é decisão do dono, em tarefa própria? | **Sim.** A T3.4 só dá o primitivo | Evita que um PR de "função compartilhada" mude o que as pessoas recebem no celular |
| **Q-6** | O `viewer` por **sessão de suporte de leitura** (papel efetivo `viewer`) segue a regra de setor do `viewer` quando o interruptor está ligado? | **Sim**, por ser o papel efetivo (`lib/auth/require-role.ts:62-111`). Estava assumido, **não verificado**; virou decisão (ver "Decisões") | Decide se o suporte de leitura enxerga o setor alheio |
| **Q-7** | Esta tarefa **não tem issue própria**: é a T3.4 da #67. A pasta se chama `67-t3-4-filtro-de-setor-no-servidor`. Abre-se uma issue para rastrear, ou fica sob a #67? | **Fica sob a #67**, como as outras tarefas T3.x. Abre issue se o revisor preferir | O `README.md` do SDD manda `<issue>-<slug>/`; há dois diretórios com prefixo `67-` |

## Decisões
Cada resposta entra aqui, com o link de onde veio. Todas vieram do [review do Sciuba](https://github.com/itConesul/CRMPI/pull/153#pullrequestreview-6092298009) (2026-11-27 18:54Z), que relata as
decisões do dono do produto nas Q-4 e Q-5 e **concorda com a recomendação da spec** nas demais.

| Data | Pergunta | Decisão | Efeito no design | Confirmado por |
|---|---|---|---|---|
| 2026-11-27 | **Q-1** espelho em TS ou função SQL com usuário explícito | **TypeScript com paridade** (recomendação) | §2.8 e §3 como estão; a variante SQL é reavaliada na T4b | Sciuba (revisor) |
| 2026-11-27 | **Q-2** lista de exceções por categoria com teto | **Aceita** | §2.7, CA-7 | Sciuba (revisor) |
| 2026-11-27 | **Q-3** chave do interruptor | **`settings.department_isolation.enabled`** (ausente = desligado) | §2.3: o TypeScript lê essa chave; a T4b usa a mesma | Sciuba (revisor) |
| 2026-11-27 | **Q-4** a T3.5 corrige o `agent` em modo `own` ver tudo nas rotas admin | **Sim**, e o efeito vai num fragmento de `.changes/` | R-6; fica como requisito da T3.5 | **dono do produto**, via Sciuba |
| 2026-11-27 | **Q-5** aplicar a decisão no push de `message.received` | **Sim, tarefa própria e com prioridade: antes da T3.5** | `01-requisitos.md` (fora de escopo) e `04-tarefas.md` (ordem) | **dono do produto**, via Sciuba |
| 2026-11-27 | **Q-6** suporte de leitura segue a regra do `viewer` | **Sim** (recomendação) | §1 deixa de ter essa hipótese como não verificada | Sciuba (revisor) |
| 2026-11-27 | **Q-7** fica sob a #67, sem issue própria | **Sim** (recomendação) | README mantém a referência à #67 | Sciuba (revisor) |

## Comentários de review

| Data | Quem | Ponto | Como foi atendido |
|---|---|---|---|
| 2026-11-27 18:54Z | Sciuba, [review do Sciuba](https://github.com/itConesul/CRMPI/pull/153#pullrequestreview-6092298009) (`CHANGES_REQUESTED` sobre `2101149`) | **1.** `crm_lead_activities` está fora do conjunto protegido, então a varredura nunca acusaria uma leitura dela com client admin; classificar as leituras; registrar que `ai_chunks` também está fora e depende da P-B | `crm_lead_activities` **entrou** no conjunto (§1, no comando e na contagem); as leituras estão classificadas (§1: `get-lead-context` e `export-collector` → `sistema`, `leads/_handler` → `mcp`, três mistos → `indeterminado`); `ai_chunks` fica fora **por escolha**, dependente da P-B, escrito no §1 e no fora de escopo. Os números foram **refeitos e conferidos por comando**: 263 / 119 / 58 / 44. O review também lembrou da decisão D e do F6-2: a spec ganhou o primitivo `podeVerLead` (§2.2b) para a composição lead E conversa |
| idem | idem | **2.** A regra da varredura (§2.7) não cobre nome de tabela em variável (`.from(tabela)`, como o `ai/evolution`), e o R-2 prometia "string em qualquer posição" sem a regra e sem teste. Definir o que acontece, ter o caso sintético na CA-6; o mesmo para a leitura embutida | §2.7 reescrita com **as quatro formas de leitura**: `.from(<variável>)` com admin **reprova como `indeterminado-tabela`** (medido: **8 chamadas em 7 arquivos**, listadas), leitura embutida acusada (medido: 2), `.storage.from(bucket)` excluído, e a varredura passa a ser **só de leitura**. A CA-6 ganhou **um caso sintético por forma** (a a i), inclusive o helper `ler("event_log", …)` do `ai/evolution`. O R-2 foi corrigido e diz que a primeira versão prometia sem cumprir |
| idem | idem | Q-4 e Q-5 respondidas pelo dono | Registradas acima. A Q-5 mudou a ordem em `04-tarefas.md`: **o push vem antes da T3.5** |

## Medições da implementação (PR de código, medido em `55991ea`, 2026-11-30)

**T0 — sonda do filtro PostgREST por recurso embutido (R-5). Resultado: a sintaxe PASSA.** Contra o PostgREST do
Supabase local de desenvolvimento (só leitura; 39 conversas, 54 mensagens), a partir de `messages` com
`conversations!inner(id)`: o `or` no recurso embutido (`conversations.or=(…)`) aceitou `and(...)` aninhado, `or(...)`
aninhado e `department_id.in.(…)`, e o filtro impossível `and(a.is.null,a.not.is.null)` devolveu 0 linhas. As seis
consultas concordaram com o SQL. **Limites, declarados:** (1) o banco de dev não tem nenhuma conversa com setor e só uma
com dono (sem mensagens), então as consultas que **discriminam** são poucas (o `or` que exclui por dono ou por setor);
(2) **o desempenho com volume NÃO foi medido** (39 conversas); (3) a sonda não usou o `supabase-js`, só HTTP. O
renderizador PostgREST **fica na tarefa**, e a CA-3 continua dizendo que ponta a ponta é da T3.5 com uma rota real.

**T5 — o que a varredura acusa na árvore real (por chamada, `app/`, `lib/`, `workers/`), depois da review do #160:**
**279 chamadas em 120 arquivos**: `admin` 66, `indeterminado` 108, `pg` 97, `embutida` 4, `indeterminado-tabela` 4. Por
categoria da lista de exceções: **plataforma** 6 arquivos; **sistema** por prefixo (cron, webhooks, workers, motor do
agente, follow-up, roteamento e mais 9 diretórios); **pessoa 14**, **mcp 6** e **indeterminado 25** por arquivo (o teto).
A lista **não nasce vazia** (Q-2). *(A primeira versão media 255 chamadas em 108 arquivos, com teto 12, 6 e 23: ver
"Review do #160" abaixo para o que mudou e por quê.)* Para reproduzir: `pnpm exec vitest run tests/unit/visibilidade-varredura.test.ts`.

**Onde a medição diverge da spec (e por quê):**
- `.from(<variável>)` com admin: a spec mediu **8 chamadas em 7 arquivos** por `grep`, **sem separar leitura de escrita**.
  A varredura acusa **4**, porque `add-tag`, `web_push` e `apagar-dados-operacionais` só **escrevem** (`update`/`delete`
  sem `select`), e a varredura é só de leitura (§2.7).
- Leitura embutida: a spec mediu **2**; a varredura acha **4 chamadas em 3 arquivos**. A nova é
  `lib/followup/silence-sweep.ts:208` (duas chamadas), que o `grep` da spec não pegava. Está sob o prefixo `sistema`
  (`lib/followup/`).
- `indeterminado`: a spec estimou 38 arquivos por marca; a varredura dá **44** com o client por parâmetro ou por
  contexto (`ctx.supabase`, `client`), mais os de `pg`. Heurística declarada no analisador: o nome `admin` indica admin.

## Desvios da spec (cada um escolhido, nenhum silencioso)
1. **Paridade com o interruptor de setor LIGADO não é contra o SQL.** `fn_can_view_conversation` ainda tem dois
   argumentos e não conhece o setor; a T4b a reescreve. As células com setor ligado são provadas pela tabela de casos
   (`regra.test.ts`) e pelo **fragmento SQL contra um conjunto semeado** (`visibilidade-ts-igual-sql.test.ts`). Um guarda de
   `pronargs` reprova quando a assinatura mudar, obrigando a estender a matriz. A spec (§2.8) já dizia "quando a função SQL
   ganhar o terceiro argumento, a matriz é a prova"; só não dizia o que fazer **antes** dele.
2. **A forma da `RegraEfetiva` difere do contrato de §3:** `{ donoId, modo: "tudo"|"sem_dono"|"nada", setores|null }` no lugar
   de `{ donoId, semDono, todosSemSetor, setores }`. §3 diz que "os nomes são proposta". A mudança carrega a regra
   inteira "o dono OU (setor passa E modo passa)" em três campos, sem o `todosSemSetor`, que era sempre verdadeiro.
3. **A parte unitária da CA-4** (`lib/visibilidade/paginacao.test.ts`, com cliente falso) **não foi escrita:** não há rota
   nem listagem em que um cliente falso pagine; o teste seria sobre um consumidor que não existe. A CA-4 está provada **no
   SQL** (`count(*)` com o fragmento menor que o total sem filtro). **A parte de cliente falso entra na T3.5**, com a
   primeira rota real.
4. **Ordem vermelho-primeiro:** os testes unitários foram vistos vermelhos contra um stub antes do código. O
   **invariante de banco** foi escrito **depois** do código, porque o Docker só estava disponível então; a vigilância dele
   foi provada por **sabotagem** (6 testes reprovam), não por tê-lo visto vermelho antes.
5. **Onde mora o analisador:** `tests/unit/visibilidade-varredura.analisador.ts`, e não `lib/`, porque importa
   `typescript` (dependência de desenvolvimento). A spec dizia só "função de análise exportada".

## Review do #160 (Sciuba, `33c2ab8`): o que mudou, e o que a varredura NÃO cobre

1. **SQL só era visto em arquivo que importa `pg`.** Tirei a condição: toda `.query(…)` cujo texto cite tabela protegida em
   `from`/`join` é analisada, importe o arquivo `pg` ou não (o pool compartilhado chega por `getRequestPool()`). Acusou
   **exatamente os três arquivos que o review listou**, e nenhum a mais: `app/api/v1/ai/cases/[id]/reply/route.ts` e
   `app/api/v1/conversations/[id]/draft-reply/route.ts` entram como **pessoa** (o `GET` do segundo confere antes a conversa
   com a sessão: é o motivo para a T3.5 classificar por chamada, não para isentar), e `lib/atendimento/fronteira-server.ts`
   como **indeterminado** (conexão por parâmetro). **O teto subiu de 41 para 44 (pessoa 12→14, indeterminado 23→24) por
   causa destes três, e é dívida REVELADA, não nova:** eles já liam tabela protegida e estavam invisíveis. (Depois, o #163
   acrescentou `lib/conversations/visita-do-gestor.ts`: indeterminado 24→25, item 6.) Cada acusação tem caso sintético
   ((d4) e (d5)).
2. **A legitimidade passou de POR FUNÇÃO para POR CONSULTA**, como a §2.7 pede. Antes, um `filtroPostgrest` em qualquer ponto da
   função silenciava todas as consultas dela. Agora a consulta só é legítima se o filtro está **nos argumentos da cadeia** (ou
   no SQL e nos parâmetros), ou num identificador que o carrega (ponto fixo: `const w = fragmentoSql(…)`, depois
   `"… " + w.sql`), ou se o **resultado** é conferido por `podeVer*` (`const { data: row } = await …` e o predicado menciona
   `row`). Casos (m) a (m5): uma consulta filtrada **não** livra a ao lado; um filtro calculado e não usado **não** livra;
   o predicado sobre OUTRA variável **não** livra. Só a declaração de ator `sistema` com motivo vale para o escopo da
   função (é o ator que se declara, não a consulta). **Nenhum desvio da spec fica aqui.** Não apareceu arquivo novo sem
   cobertura por causa disso: os 120 arquivos já estavam na lista.
3. **Client desestruturado** (`({ db }: Deps)`, `const { supabase } = ctx`, `{ admin: leitor }`) é acusado como
   `indeterminado` (ou `admin`, se o nome for admin), e **`createClient` importado direto de `@supabase/supabase-js`**
   (inclusive com alias) é tratado como **admin**, porque aceita a service role. Caso (n) e (o). A heurística é pelo NOME e está
   declarada no cabeçalho do analisador. Hoje nenhum arquivo novo sai disso (`lib/escalacao/retomada.ts`, que o review
   citou, é visto e está sob o prefixo `sistema`).
4. **Platform admin.** `fn_can_view_conversation` e `fn_can_view_lead` devolvem `true` primeiro para platform admin e o
   espelho não tem esse ramo. **Registrado como limite e provado**: o invariante ganhou o caso, que mostra o SQL liberando
   (`true|true` nos três modos) e o TypeScript, sem papel, negando. A diferença é para o lado **restritivo** (não vaza nada)
   e é por desenho (§2.2b: o platform admin chega à rota de pessoa como **papel efetivo** pela sessão de suporte, e as rotas de
   plataforma estão isentas por categoria). Se alguém "consertar" o espelho sem decidir o ator, o caso fica vermelho.
5. **Ainda NÃO coberto pela varredura** (declarado no cabeçalho do analisador): SQL montado por concatenação de pedaços ou
   guardado em outro arquivo; `.from(<variável>)` com client que também é parâmetro; client admin em propriedade fora do padrão
   de nome; **cadeia montada em passos** (`let q = db.from(…); q = q.or(f)`), que é acusada mesmo filtrada; e `.rpc()`.
6. **Ordem de merge com o #163: aconteceu, e está resolvida aqui.** O #163 entrou na `develop` enquanto este PR estava
   aberto, e a varredura passou a acusar `lib/conversations/visita-do-gestor.ts:34` (client por parâmetro, arquivo novo; o
   Sciuba tinha avisado). Como este PR entra depois, **ele ajusta**: a linha entrou como `indeterminado` (destino: classificar o
   chamador; hoje é só `messages/_handler.ts`, compartilhado com o MCP) e o teto foi de 24 para **25**. O arquivo só lê o titular
   da conversa para o gestor, mas a varredura não decide pelo conteúdo: decide pela passagem pela função.

## Aprovação
- [x] **Spec aprovada por:** Sciuba, em 2026-11-27 19:38Z, sobre `e0748b3`, com o CI verde ([review](https://github.com/itConesul/CRMPI/pull/153#pullrequestreview-6092685093)) — implementação liberada, em PR novo para a `develop`, seguindo `04-tarefas.md`. **Limite declarado pelo revisor:** reproduziu as contagens (263, 119, 58, 44 e as 8 chamadas `.from(<não literal>)`) em `ddc5b2b`, mas **não** rodou a contagem de leitura embutida **nem a sonda do PostgREST**: as duas são medidas da implementação (a T0 é a sonda)
- [x] **Q-1 a Q-7** respondidas e registradas acima ([review do Sciuba](https://github.com/itConesul/CRMPI/pull/153#pullrequestreview-6092298009))
