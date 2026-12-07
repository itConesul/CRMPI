# 05 — Revisão e aprovação

## Decisões do dono do produto (2026-12-07)
Texto das dez decisões em [`01-requisitos.md`](01-requisitos.md) (D1 a D10). A spec implementa exatamente isso; o que o dono não decidiu está em "Perguntas em aberto" abaixo, com recomendação, e **não foi inventado**.

| Data | Pergunta / mudança | Decisão | Quem |
|---|---|---|---|
| 2026-12-07 | Uma organização ou duas; onde ficam Conesul e Montanes | Uma organização, base única; as duas empresas são unidades acima dos departamentos | dono |
| 2026-12-07 | Acesso a funil do atendente | Explícito, pessoa a pessoa | dono |
| 2026-12-07 | Alcance do gerente | Unidades liberadas pelo admin | dono |
| 2026-12-07 | Contato e CPF fora do alcance | Só vê por vínculo; CPF informa "já existe" | dono |
| 2026-12-07 | Onde mora o funil de entrada (D9 deixou para a spec propor) | No número (`channel_sessions`); agente herda. Justificativa em `02-design.md` §3.5 | proposta da spec, **a aprovar** |

## Respostas do dono (2026-12-07)

Perguntas de negócio, respondidas uma a uma pelo dono:

| ID | Resposta | Diferença da recomendação |
|---|---|---|
| Q-5 | `viewer` segue o acesso por funil, como o atendente | igual |
| Q-6 | Contato sem card nem conversa: vê quem o criou, o gerente e o `admin` | igual |
| Q-7 | Só o `admin` edita funis, acessos e ligações; o gerente lê | igual |
| Q-8 | Atendente que perde o funil perde de vista os cards dele ali; o gerente é avisado com a contagem | igual |
| Q-10 | **Cadeia A→B→C permitida**, cada salto uma regra própria, disparado por um ganho novo (de pessoa ou da IA). O sistema recusa regra que feche ciclo (voltar a funil já presente na cadeia) e nunca dispara dois saltos no mesmo evento | **diferente**: a spec recomendava um salto só. A guarda deixa de ser "profundidade 1 do motor" e passa a ser: (a) recusar ciclo na criação da regra; (b) idempotência por (regra, card de origem) já prevista em `crm_lead_handoffs`; (c) um evento de ganho dispara no máximo uma vez cada regra |
| Q-11a | Cliente que já tem card aberto em B: **cria outro card mesmo assim**. "Cada negócio é um negócio independente", e o mesmo cliente pode estar em momentos diferentes de negócios diferentes | **diferente**: a spec recomendava `skip`. Não há opção `skip` nesta entrega; o novo card nasce ligado ao card ganho de origem (`crm_lead_handoffs`), o que já distingue um negócio do outro |
| Q-11b | Responsável do novo card: configurável na regra (sem responsável, o mesmo de A ou pessoa fixa); padrão sem responsável | igual |

Perguntas técnicas Q-1, Q-2, Q-3, Q-4, Q-9 e Q-12: **recomendação da spec adotada** em 2026-12-07, sem objeção do dono até aqui. Ele pode revertê-las na aprovação.

## Perguntas em aberto
Cada uma tem recomendação, mas **só vira regra com a resposta do dono**. "Bloqueia" diz qual PR não pode começar sem ela.

| ID | Pergunta | Recomendação | Bloqueia |
|---|---|---|---|
| Q-1 | Ligar `unit_access` exige `department_isolation` já ligado, ou liga os dois juntos? | Exigir, sem ligar sozinho (o assistente mostra o que falta) | PR8 |
| Q-2 | Com o interruptor ligado, funil **sem departamento** (dado antigo): quem vê? | Gerentes e `admin` veem; `agent` só com linha de acesso. O dado antigo nunca some para quem gerencia | PR4b |
| Q-3 | Departamento **sem unidade**: gerente de qualquer unidade vê, ou só `admin`? | Gerentes veem (falha aberta, como o funil sem departamento) até o admin ligá-lo a uma unidade | PR4b |
| Q-4 | Gerente **sem nenhuma unidade** liberada: vê só o dado sem unidade, ou nada? | Só o dado sem unidade (nunca o dado de unidade). Quem quer "nada" tira o papel de gerente | PR4b |
| Q-5 | `viewer`: segue o acesso por funil (leitura) como o atendente, ou continua vendo todos os cards como hoje? | Segue o acesso por funil; é o papel mais barato de errar para o lado do vazamento | PR4b |
| Q-6 | **Contato órfão** (sem card e sem conversa): quem vê? E o atendente que acabou de cadastrar um contato e ainda não criou card? | Gerente e `admin` veem; o atendente vê o contato que **ele criou** até existir vínculo (precisa de `created_by` em `contacts`; verificar no PR5). Sem isso o atendente cadastra e o contato "some" | PR5 |
| Q-7 | O gerente pode editar o funil, o acesso por pessoa e as ligações da sua unidade, ou só `admin`? D5 diz que ele "vê tudo" | Só `admin` edita; gerente lê | PR3 |
| Q-8 | Atendente **dono de um card** cujo funil deixou de ser liberado a ele: perde de vista (recomendado, D4 é "explícito") ou segue vendo os cards que ele já tem? | Perde de vista; o gerente é avisado com a contagem (CA-11) | PR4b |
| Q-9 | Token de API e MCP: tem dono (usuário)? Se sim, o alcance dele nunca excede o do criador? | Sim, nunca excede; verificar `api_tokens` no PR4a (NÃO VERIFICADO 4) | PR4a |
| Q-10 | Cadeia A→B→C automática (cada salto declarado por regra): permitir? Hoje o motor corta em profundidade 1 | Não nesta entrega (laço infinito é o risco); o caso real é um salto. Reabrir se o fluxo jurídico→cobrança precisar de dois | PR7 |
| Q-11 | Na passagem A→B: dono do novo card (`null`, mesmo dono ou fixo) e o que fazer quando o contato **já tem card aberto em B** | Padrão `null` (cai na fila de B) e `skip` com registro no log; os outros dois ficam como opção da regra | PR7 |
| Q-12 | Ao ligar um número a um departamento: conversas existentes dele não mudam (a #135 sugere isso). Faz falta um **botão em lote** "mover conversas abertas deste número para o departamento"? E conversa de **grupo** e conversa **aberta manualmente**? | Nada muda sozinho; botão em lote fica fora desta entrega; grupo segue sem setor (`@g.us` já é pulado do CRM); conversa manual herda o departamento do número escolhido | PR2 |

## Onde o código atual contradiz as decisões do dono
1. **D9 — funil de entrada único.** `lib/leads/nascimento-do-lead.ts` usa o `is_default` da organização (índice único `uniq_crm_pipelines_org_default`): um só funil de entrada para todos os números. A spec troca por entrada no número, com `is_default` como último recurso. Não é contradição de dado, é de modelo.
2. **D10 — o motor de automação não escuta `lead.won/lost/assigned`** (`lib/automation/engine.handler.ts:9`), embora o trigger grave os eventos. Efeito colateral importante: **regras que o usuário já tenha criado com esses gatilhos nunca dispararam**. Ao corrigir (PR0), elas passam a disparar. Por isso o aviso na tela e o fragmento.
3. **D10 — `create_or_move_lead` recusa funil diferente do atual** (`cross_pipeline_move_not_allowed`). A passagem A→B precisa de ação nova, não de ajuste nessa.
4. **D4 e D5 — `fn_can_view_lead(org, owner)` não conhece funil nem unidade.** `viewer`, `manager` e `admin` veem todos os cards, e `agent` em modo `all` também.
5. **D5 — `manager` vê todas as conversas da organização** (`fn_can_view_conversation`, 0253/0257); não há alcance por unidade.
6. **D7 — `contacts` é visível a toda a organização** (`tenant_isolation_contacts_all`). E o `23505` do índice único de CPF hoje confirma a existência do contato por si só: precisa de contrato único (§4.1).
7. **D8 — a conversa nasce sem setor** em todo número (spec da #67, `02-design.md` §2.2; #135 aberta). O texto da #67 precisa ser corrigido no PR2 (regra 16 do Definition of Done).
8. **D4 — PRD-01 e CLAUDE.md** dizem "Permissão por pipeline (`user_pipeline_access`) NÃO entra no MVP". A condição de entrada ("quando um cliente real pedir") foi cumprida; os dois textos mudam no PR0 e no PR3.
9. **D3/D4 — assimetria deliberada:** pertencer ao departamento dá acesso a **conversas** (#67), mas **não** a funil (D4). Um atendente do Comercial vê a conversa de um cliente e pode não ver o card dele. É o que foi decidido; a tela de equipe mostra "membro sem funil liberado" para evitar surpresa.
10. **`pipeline_ids` do agente é escopo só de escrita** (0125): o agente de IA nativo lê tudo (`sistema`). Não contradiz D9, mas o agente de uma unidade **consegue ler** cards de outra. Fora de escopo aqui; vale uma issue própria se o dono quiser isolar leitura do agente.

## Comentários de review
| Data | Revisor | Comentário | Resolução |
|---|---|---|---|

## Aprovação
- [x] **Aprovada por:** dono do produto (Sciuba) em 2026-12-07 — "seguir com o merge e com toda a implementação"; Q-1 a Q-12 respondidas ou com a recomendação adotada
