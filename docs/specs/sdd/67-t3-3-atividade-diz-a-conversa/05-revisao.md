# 05 — Revisão e aprovação

## Perguntas (cada uma com a recomendação da spec; **nenhuma respondida ainda**)

| # | Pergunta | Recomendação desta spec | Por que importa |
|---|---|---|---|
| **Q-1** | A coluna usa **FK simples** (`references conversations(id)`) com o trigger garantindo a mesma organização, ou **FK composta**, que exige criar `unique (id, organization_id)` em `conversations`? | **FK simples + trigger.** Há onze FKs simples para `conversations` (precedente), e o índice único novo ficaria numa tabela quente só para uma garantia que o trigger já dá. Reavaliar se a T4b criar o índice por outro motivo | Decide se a migration cria um índice único em `conversations` |
| **Q-2** | `on delete` da FK: **`set null`**, `cascade` ou `no action`? | **`set null`.** Aqui o `null` é o lado **seguro** (vira `manager`+). `cascade` apagaria a história do lead (anti-pattern nº 7); `no action` bloquearia apagar conversa, que a #99 já fechou para a API mas o `service_role` ainda faz | Contrasta com `conversations.department_id` (T4a), onde o `null` abre a visibilidade e por isso a escolha foi `no action` |
| **Q-3** | A lista conversacional são os **sete** tipos que o dono nomeou, ou entram `send_vetoed`, `promise_unowned`, `next_action_*` e/ou `note`? | **Os sete**, e a **T0 mede** o `payload` dos outros. Se algum carregar texto de conversa, **volta ao dono** (a decisão F6 diz que tabela com texto de conversa entra sem nova decisão, mas **tipo** não foi dito) | Quem não está na lista continua sob a regra de lead de hoje |
| **Q-4** | **Pergunta 5 da #67** (ainda sem resposta): a atividade conversacional exige a visibilidade do lead **E** da conversa (adotada, a confirmar) ou só a da conversa? | **Não bloqueia esta spec**: a T3.3 só grava, e a coluna é a mesma nas duas respostas. Só muda a policy da T4b | Evita que esta spec fique esperando uma resposta que ela não usa |
| **Q-5** | Atividade conversacional **sem origem identificável** fica `null` e só `manager`+ a vê. Aceita que o **histórico** de `ai_turn` (cujo job pode ter sido expurgado) vire `manager`+ para a maioria, sem medir a proporção antes? | **Sim**, é o que a decisão F6-2 já escolheu; a proporção real é medida pela T3.2 (iv) numa instalação real e **não** bloqueia esta spec | Se a proporção for alta, um atendente deixa de ver o histórico de turnos da IA no lead. Falha fechada, mas perceptível |
| **Q-6** | O gate de "emissor não esquece a conversa" é **o compilador (união discriminada) + aviso em tempo de execução**, ou também um **`CHECK`/trigger** que recuse a linha sem conversa? | **Compilador + aviso.** `CHECK` quebra o `update.sh` do clone com atividade legada, e a coluna `type` é de vocabulário aberto (`CLAUDE.md`). Trigger que preenche sozinho esconderia o esquecimento | Decide se o banco ou o código vigia o emissor novo |
| **Q-7** | **Um PR ou dois** (banco primeiro, depois código)? | **Dois.** O `update.sh` aplica o banco antes da imagem, e o banco novo convive com a imagem antiga (coluna nulável). Um rollback de imagem não mexe no banco | Reduz o raio de um problema de migration e de um de emissor |

## Decisões
Cada resposta entra aqui, com o link de onde veio.

| Data | Pergunta | Decisão | Efeito no design | Confirmado por |
|---|---|---|---|---|
| — | — | — | — | — |

## Comentários de review

| Data | Quem | Ponto | Como foi atendido |
|---|---|---|---|
| 2026-11-30 | Sciuba (review de `03e300e`, #158) | §2.3: o gatilho sem `security definer` recusa a atividade de quem acabou de transferir e já não vê a conversa; perde-se a linha | Função passa a `security definer` com `revoke execute ... from public, anon, authenticated` (02-design §2.3, RNF-1, CA-8). **Medido pelo revisor** (insert recusado com a coluna, passa com `definer`); o `revoke` **não foi testado** por ele nem por mim: é a T1 |
| 2026-11-30 | Sciuba | CA-5 sem o caso de quem não vê a conversa | CA-5 ganha o caso como `authenticated` com sessão real, para a transferência e para o `release`, e a sabotagem "tirar o `security definer`" (03-testes). Cliente falso ou sem sessão não pega isso |
| 2026-11-30 | Sciuba | A próxima migration é a `0245`; reconferir as linhas do `baseline.sql` | `0245` em 02-design, 04-tarefas e na tabela da T3.3. Linhas citadas **reconferidas**: o diff da `develop` desde `03e300e` só acrescenta ao fim do baseline (a partir da 23998) |
| 2026-11-30 | (autor) | Efeito colateral do `definer`: a consulta ao lead também deixa de passar pela RLS | R-8 em 02-design; o caso entra na T1 e o resultado é **registrado**. Não medido |

## Medições de pré-implementação
- **T0:** a preencher (payload dos tipos fora dos sete; contagem por situação de origem no banco de desenvolvimento;
  emissores que não chamam `registraFalhaDeAtividade`). **Ambiente de desenvolvimento, nunca proporção de produção.**

## Aprovação
- [ ] **Spec aprovada por:** (revisor), em (data) — implementação liberada, em PR novo para a `develop`, seguindo `04-tarefas.md`
- [ ] **Q-1 a Q-7** respondidas e registradas acima
