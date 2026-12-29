# Hierarquia e acesso — a regra do piloto

**Para quem é:** quem opera a instalação (dono, administrador). Não precisa ler código.
**Estado:** a **regra do dono de 2026-12-22** (logo abaixo) vale sobre todo o resto. As decisões de 2026-12-14 (seção 7.0) seguem
valendo onde não a contradizem; a 7.0 item 4 foi retirada. Nada aqui muda o sistema; descreve o que a regra faz e onde ela
diverge do que foi decidido. Derivado da spec 263 (`docs/specs/sdd/263-unidades-departamentos-funis/02-design.md` §4) e
conferido **linha a linha contra o `supabase/baseline.sql`** (o que o banco faz de verdade) em 2026-12-14.

**Legenda das células e dos casos**

| Marca | Significa |
|---|---|
| ✅ | A spec e o código dizem a mesma coisa. |
| ⚠️ D-n | O código diverge da spec ou do que faz sentido. Está listado na seção 7, com uma pergunta. |
| ❓ | Li a regra, mas não a provei no banco. Vira caso de teste no P3a. |
| **Prova** | Coluna que aponta o teste que vigia a linha. `M-nn` = caso novo do P3a (`tests/invariants/matriz-de-acesso.test.ts`); nome de arquivo = teste que já existe. |

---

## 0. A regra do dono (2026-12-22) — vale sobre todo o resto

```
Escritório (a instalação; o admin a vê em Gestão)
 ├─ Unidade de negócio: Cone Sul (marcas e patentes)       ← no sistema, uma ORGANIZAÇÃO
 │   ├─ Departamento: Paralegal ── Funis do Paralegal ── Números que caem nesses funis
 │   ├─ Departamento: Financeiro ── …
 │   └─ Departamento: Comercial ── …
 └─ Unidade de negócio: Montañés Albuquerque Advogados     ← outra ORGANIZAÇÃO
     └─ Departamento: Jurídico ── …
```

1. **Unidade de negócio = organização.** Dados totalmente separados. Quem trabalha nas duas recebe convite nas duas e troca pelo
   seletor no topo; quem está numa só entra direto nela. O admin da plataforma vê as duas em Gestão e entra em qualquer
   uma pelo **Entrar** da lista: na primeira vez vira administrador dela, com registro na auditoria (decisão de 2026-12-29).
2. **Departamento** pertence à unidade de negócio. **Funil** pertence a um departamento. **Número de WhatsApp** pertence a um
   departamento e cai num funil desse mesmo departamento (a tela de Conexões e o banco recusam funil de outro departamento).
3. **Atendente e leitor só acessam o que é dos departamentos de que são membros:** as conversas (desde a T3.4) e os funis e os
   negócios deles (desde a migration 0286). Funil sem departamento continua visível a todos.
   **Tarefas e agenda** também (decisão de 2026-12-26, migration 0287): a tarefa de um negócio segue o negócio; a tarefa sem
   negócio e o compromisso marcado à mão são de quem divide departamento com quem criou ou recebeu. Quem criou e quem recebeu
   veem sempre, mesmo sendo de outro departamento. O compromisso que nasceu de uma conversa segue a conversa: o
   responsável de outro departamento vê só o horário ocupado.
   **Contatos são de todos** os departamentos da unidade de negócio (mesma decisão): um contato pode gerar negócios em vários
   departamentos, e o cadastro é reaproveitado. Entre unidades de negócio não há compartilhamento.
4. **Gerente e admin** veem a unidade de negócio inteira.
5. O interruptor que liga tudo isso é o **isolamento por departamento** (Configurações › Distribuição de atendimento). Desligado,
   todos veem a unidade de negócio inteira, como antes.

**O piloto não usa o "acesso por unidade"** (seções 1 a 6 abaixo). Aquela camada, a "Unidade" DENTRO de uma organização, serve a
quem precisa de divisões internas com gerentes separados. Para a estrutura acima ela é redundante: a separação entre Cone Sul e
Montañés já é a das organizações. Passo a passo: [`docs/runbooks/ativacao-do-piloto.md`](../runbooks/ativacao-do-piloto.md).
Prova da regra 3: `tests/invariants/funil-segue-o-departamento.test.ts` e
`tests/invariants/tarefa-e-agenda-seguem-o-departamento.test.ts`.

## 1. O modelo, em português (acesso por unidade — fora do piloto)

```
Organização (Cone Sul)
 ├─ Unidade (Cone Sul PI)            ← uma "empresa" dentro da organização
 │   └─ Departamento (= equipe)      ← ex.: Comercial, Pós-venda
 │        └─ Funil                   ← cada funil pertence a UM departamento
 └─ Unidade (Montanes)
     └─ Departamento …  └─ Funil …
```

- **Unidade** — Cone Sul e Montanes. Só o `admin` cria, renomeia ou apaga. Apagar uma unidade que ainda tem departamento é recusado.
- **Departamento (= equipe)** — pertence a UMA unidade. Uma pessoa pode estar em VÁRIOS departamentos. Pertencer ao departamento dá acesso às **conversas** dele. **Não** dá acesso a funil nenhum.
- **Funil** — pertence a UM departamento. A unidade do funil não é gravada: é a do departamento dele. Mudar o funil de departamento muda, na hora, quem o vê.
- **Número de WhatsApp** — pertence a UM departamento. A conversa que chega nasce no departamento do número. O número também guarda o funil e a etapa de entrada (precisa ser um funil do mesmo departamento).
- **Pessoa** — tem UM papel na organização e, conforme o papel, três cadastros que decidem o que ela alcança:

| Cadastro | Onde se faz | Vale para |
|---|---|---|
| **Papel** (admin, gerente, atendente, leitor) | Equipe | todos |
| **Unidades que gerencia** | Equipe › pessoa | só o **gerente** |
| **Funis liberados** | Equipe › pessoa, ou "Quem acessa este funil" | **atendente** e **leitor** |
| **Departamentos de que é membro** | Departamentos | atendente e leitor (conversas) |

Nomes no sistema: papel `admin` = administrador, `manager` = gerente, `agent` = atendente, `viewer` = leitor.

> **A regra só vale com o interruptor LIGADO** (seção 6). Desligado, o sistema se comporta como antes: todo membro vê a
> organização inteira, limitado só pelo "modo de visibilidade" e pelo isolamento por departamento. O interruptor vem
> **desligado** de fábrica; ligar exige o isolamento por departamento, a estrutura completa e a confirmação de quem administra (seção 6).

### Duas réguas que se somam
1. **Alcance** (o que a pessoa *pode* alcançar): unidade → funil → negócio → contato. É o que este documento chama de "a regra".
2. **Modo de visibilidade** (o que ela vê *dentro* do que alcança), configuração antiga da organização, `visibility_mode`:
   `own_and_unassigned` (padrão: só os dela e os sem responsável), `all` (todos), `own` (só os dela). Vale para o **atendente**.
   Gerente, admin e leitor **ignoram** esse modo nos negócios. As duas condições se somam (E).

---

## 2. A matriz papel × objeto (com o interruptor ligado)

Cada célula diz **vê / edita** e, quando precisa, **qual cadastro libera**. "Org" = organização inteira.

### 2.1 Estrutura

| Id | Objeto | admin | gerente | atendente | leitor | Código × spec | Prova |
|---|---|---|---|---|---|---|---|
| E1 | **Unidades** | vê e edita todas | vê as dela (e as sem unidade). **Não edita** | não lista | não lista | ✅ | M-01 · `unidades-estrutura` |
| E2 | **Departamentos** | vê e edita todos | vê os das unidades dela + sem unidade. **Não edita** | vê os de que é membro | idem | ✅ | M-02 |
| E3 | **Funis e etapas** | vê e edita todos | vê os funis dos departamentos das unidades dela, mais os **sem departamento** e os de departamento **sem unidade**. **Não edita** (nem cria funil) | vê **só os liberados** a ela (Funis liberados). **Não edita** | idem atendente | ✅ (só admin escreve: Q-7) | M-03 · `visibilidade-por-unidade` · `funil-criar-com-interruptor-ligado` |
| E4 | **Número de WhatsApp / canal** | vê e edita | ❓ vê o canal; só admin edita | ❓ | ❓ | ❓ não confirmei a leitura de `channel_sessions` por papel | M-04 |
| E5 | **Quem acessa o quê** (Funis liberados, Unidades que gerencia) | edita | lê o das unidades dela | lê o dela | lê o dela | ✅ | M-05 · `acesso-por-funil-estrutura` |

### 2.2 Negócios e contatos

| Id | Objeto | admin | gerente | atendente | leitor | Código × spec | Prova |
|---|---|---|---|---|---|---|---|
| N1 | **Negócio (card)** — ver | todos | todos os dos funis que ela alcança (E3) | os dos **funis liberados**, **e** dentro deles só o que o modo de visibilidade deixa (padrão: os dela + os sem responsável) | os dos funis liberados, **todos** (ignora o modo) | ✅ | M-06 · `visibilidade-por-unidade` |
| N2 | **Negócio** — criar/editar/mover/ganhar/perder | sim | sim, nos funis que vê | sim, nos que vê (e que o modo deixa) | **não** (leitor não escreve) | ✅ | M-07 |
| N3 | **Atividades, vínculos e notas do negócio** | herdam do negócio | herdam | herdam | herdam | ✅ (leitura). Escrita: ❓ | M-08 |
| N4 | **Participantes do negócio** (pessoas ligadas ao negócio) | herdam do negócio | herdam | herdam | herdam | D-3 (fechado, migration 0280): o contato do participante abre para quem vê o negócio | M-09 |
| N5 | **Contato** — ver | todos | os que têm negócio num funil que ela vê, **ou** conversa que ela vê; mais os **sem negócio nem conversa** (órfãos) | os que têm negócio num funil que ela vê (e o modo deixa), **ou** conversa que ela vê; órfão só se **ela mesma cadastrou** | idem atendente (sem o órfão: leitor não cadastra) | ⚠️ D-4 (conversa sem departamento) | M-10 · `contato-por-alcance` |
| N6 | **Contato** — criar | sim | sim | sim (precisa cadastrar cliente novo) | **não** (API e banco recusam: P1b, migration 0274) | ✅ | M-11 · `contato-criar-com-interruptor-ligado`, `tarefa-pedido-captura-contato-por-papel` |
| N7 | **Contato** — editar / apagar | edita e apaga | edita e apaga os que vê | edita os que vê; **não apaga** | **não** (API e banco recusam: P1b, migration 0274) | ✅ | M-12 |
| N8 | **CPF/CNPJ de contato fora do alcance** | acha tudo | só responde "cliente já existe" (409 `contact_exists_out_of_scope`, sem nome, sem id) | idem | idem | ✅ na API de sessão. **MCP:** o token lê a organização inteira, sem a regra de funil, unidade ou contato (P1c) | M-13 · `contatos-cpf-fora-do-alcance` |
| N9 | **Empresa do contato**, **pedidos**, **capturas de webhook** | ❓ | **pedidos:** os dos contatos que vê (os **sem contato**: só o admin). **Capturas de webhook: só o admin** | **pedidos:** os dos contatos que vê | idem atendente | ✅ pedidos e capturas (P1b, 0274). Empresa do contato: ❓ | M-14 · `tarefa-pedido-captura-contato-por-papel` |

### 2.3 Conversas, tarefas, notificações, relatórios

| Id | Objeto | admin | gerente | atendente | leitor | Código × spec | Prova |
|---|---|---|---|---|---|---|---|
| C1 | **Conversa e mensagens** — ver | todas | as dos departamentos das unidades dela (desde a 0285, D-4: as sem departamento e as de departamento sem unidade são só do admin) | só as dos departamentos de que é **membro**, e dentro delas o que o modo deixa ver (as dela / sem responsável). Conversa **sem departamento** segue só o modo (⚠️ D-4) | as dos departamentos de que é membro (sem modo); sem departamento: todas | D-4 → **feito em parte (0285)**: ligado, conversa sem departamento com unidade é só do admin, e o assistente exige número com departamento e funil. A 7.0 item 4 foi retirada em 2026-12-22: ser membro do departamento é o que dá a conversa (seção 0) | M-15 · `visibilidade-por-unidade` |
| C2 | **Notas internas da conversa** | herdam da conversa | herdam | herdam | herdam | ✅ | M-16 · `notas-internas-visibilidade-e-realtime` |
| C3 | **Tarefa** (`crm_tasks`) | todas | as do negócio ou contato que ela alcança; as **sem negócio nem contato** de quem criou ou recebeu na **unidade dela** (gerente de outra unidade não vê) | as do negócio ou contato que vê, mais as que **criou** ou **recebeu** | as do negócio ou contato que vê | ✅ (P1b, 0274) | M-17 · `tarefa-pedido-captura-contato-por-papel` |
| C4 | **Compromisso da agenda** | todos | todos | os da conversa que ela vê; sem conversa: ❓ | idem | ❓ | M-18 |
| C5 | **Notificação / Central de avisos** | tudo | avisos de conversa que ela vê; **todo** aviso do tipo "operação" (roteamento, envio travado, acesso removido…), ⚠️ D-7: de **qualquer unidade** | avisos de conversa que ela vê; avisos sem conversa de tipos "geral" são da organização inteira (⚠️ D-7) | idem | ⚠️ D-7 → **decidido**: segue o acesso ao funil/departamento/unidade de origem (7.0) | M-19 · `acesso-removido-avisa-gerente` |
| C6 | **Métricas por atendente / atrito** | todas | só o que a sessão dela enxerga | só o que ela enxerga | idem | ✅ (as funções rodam com a permissão de quem chama) | M-20 |
| C7 | **Relatório de atividades** | tudo | só o que vê | só o que vê | só o que vê | tudo (D-2 provado: a função é *invoker* e a policy da atividade herda o card) | M-21 |
| C8 | **Busca** (listas com campo de busca; a paleta de comandos só navega) | tudo | o que ela vê (as listas passam pela regra) | idem | idem | ✅ nas telas. Ferramenta de busca do MCP: o token lê a organização inteira (P1c) | M-22 |
| C9 | **Ferramenta MCP / token de API** | token da organização: tudo; token de departamentos: os departamentos dele | idem (o token não carrega papel nem pessoa) | idem | idem | ✅ por decisão (P1c): **só admin cria token, e o token lê os dados da organização inteira** (o papel dele vem do escopo `role:`, não de quem o criou) (a rota e `fn_criar_api_token`; travado por `token-so-admin-cria`). Token de não-admin exige o caminho completo, pós-piloto | M-23 |
| C10 | **Agente de IA nativo** | — | — | — | — | ✅ lê tudo da organização por desenho; **escreve só nos funis marcados** (`pipeline_ids`). Fora do piloto isolar a leitura dele | M-24 |
| C11 | **Execuções e custos da IA** (`ai_agent_runs`, `llm_calls`) | tudo | **não lê** | **não lê** | **não lê** | ✅ (P1d-1, 0278) **decisão do dono, 2026-12-16:** só o admin lê, com o interruptor ligado; `llm_calls` guarda trecho de conversa sem filtro de unidade e a leitura do gerente vazaria conversa de outra unidade. A IA está fora da Fase 1; leitura do gerente filtrada pela visibilidade da conversa fica para quando a IA entrar. Desligado: como hoje | M-24 · `p1d1-operacionais-e-filhas-por-alcance` |

> **Plataforma (suporte):** o administrador da plataforma vê e edita tudo, em qualquer organização, como o `admin`. Não é um papel do cliente.

---

## 3. Os casos de borda

O que o sistema faz **hoje** com o interruptor ligado. Quando diverge do que faz sentido, vai para a seção 7.

| Id | Caso | O que acontece | Prova |
|---|---|---|---|
| B1 | **Funil sem departamento** (dado antigo ou funil novo ainda não encaixado) | Admin e **todo gerente** veem (falha aberta, para o dado antigo não sumir de quem gerencia). Atendente e leitor só com "Funis liberados". Consequência: um funil criado e esquecido fora de departamento fica visível a gerentes das DUAS unidades. | M-30 |
| B2 | **Departamento sem unidade** | Mesmo tratamento: todo gerente vê o departamento, seus funis e suas conversas, até o admin ligá-lo a uma unidade. | M-31 |
| B3 | **Gerente de duas unidades** | Vê a soma. O contato que tem negócio nas duas aparece uma vez, com os negócios das duas. | M-32 |
| B4 | **Gerente sem nenhuma unidade** | Vê só o que não tem unidade (B1, B2) e nunca o de unidade. Para "nada", tira-se o papel de gerente. | M-33 · `visibilidade-por-unidade` |
| B5 | **Atendente sem nenhum funil liberado** | Não vê funil, negócio nem contato por negócio. **Ainda vê** as conversas dos departamentos de que é membro (e, por elas, os contatos dessas conversas). O sistema mostra "membro sem funil liberado" na tela de Equipe. | M-34 |
| B6 | **Contato com negócios nas duas unidades** | O gerente de cada unidade vê o contato e **só** os negócios e conversas da unidade dele. O atendente vê o contato se tem negócio num funil liberado a ele **ou** conversa que ele vê. | M-35 · `contato-por-alcance` |
| B7 | **Conversa num número sem departamento** | **Decidido (7.0):** com o interruptor ligado o número precisa de departamento e funil de entrada, senão o assistente não liga; conversa antiga sem funil: só admin. Corrigido na 0285 (o assistente recusa ligar com número sem departamento ou funil). Comportamento anterior, D-4: a conversa nasce sem departamento e fica visível a **todo gerente** e, pelo modo de visibilidade, a **todo atendente e leitor** de qualquer unidade. Também torna o contato visível. | M-36 |
| B8 | **Negócio que passou de um funil a outro** | O negócio **não muda de funil**. A passagem ("ganho em A cria card em B") cria um **negócio novo** em B, ligado ao de A. O de A continua ganho em A. Cada um segue a visibilidade do **seu** funil. Quem vê só B não vê A, e vice-versa; o vínculo só aparece a quem vê um dos dois. | M-37 · `passagem-entre-funis` |
| B9 | **Funil que muda de departamento** | Os negócios acompanham o funil (nada é reescrito). Gerentes da unidade antiga perdem de vista, os da nova passam a ver. Não existe ainda o aviso `pipeline_moved_department` (pendência de acabamento). | M-38 |
| B10 | **Participante do negócio** | D-3 (fechado, migration 0280): o participante aparece na lista e o **contato** dele abre para quem vê o negócio; participante de negócio fora do alcance segue fora. | M-39 |
| B11 | **Atendente perde um funil em que tinha negócios** | Os negócios **não mudam de dono**. Ele deixa de vê-los. O gerente e o admin recebem um aviso com a contagem (`access_removed_with_cards`). | M-40 · `acesso-removido-avisa-gerente` |
| B12 | **Gerente perde a unidade** | Perde de vista o que era da unidade. Os negócios em nome dele ficam. ⚠️ Não há aviso ao admin hoje (a spec prometia). | M-41 |
| B13 | **Contato sem negócio nem conversa (órfão)** | Admin e **todo gerente** veem. O atendente vê o que ele mesmo cadastrou, até surgir um vínculo. ⚠️ D-8: um órfão é visível ao gerente das duas unidades. | M-42 |
| B14 | **Pessoa fora da organização / papel removido** | Não vê nada. Convite revogado: não entra. | M-43 |
| B15 | **Interruptor desligado depois de ligado** | Volta ao comportamento antigo na hora. Nada foi apagado nem reescrito; os cadastros (unidades, funis liberados) ficam guardados. | M-44 · `visibilidade-chave-desligada-igual-a-antes` |

---

## 4. Como uma pessoa passa a ter acesso (o que cada cadastro libera)

| Quero que… | Cadastro que libera |
|---|---|
| …alguém administre tudo | Papel **admin** |
| …alguém gerencie a Montanes | Papel **gerente** + Unidades que gerencia = Montanes |
| …alguém trabalhe os negócios de um funil | Papel **atendente** + **Funis liberados** (um a um) |
| …o mesmo atendente atenda as conversas do departamento | **Membro do departamento** (separado do funil) |
| …alguém só acompanhe | Papel **leitor** + Funis liberados |
| …alguém passe a receber conversas de um número | O número precisa ter **departamento**, e ela ser membro dele |

**Atenção, a assimetria deliberada:** ser do departamento libera as **conversas**, mas não o **funil**. Um atendente do
Comercial pode ver a conversa de um cliente sem ver o negócio dele, se não tiver o funil liberado. O convite do P2 deve
pedir os dois.

---

## 5. O que cada papel vê ao entrar (resumo para o roteiro de conferência)

- **Administrador:** tudo, nas duas unidades. Único que configura unidades, departamentos, funis, acessos e o interruptor.
- **Gerente da Montanes:** a árvore da Montanes (departamentos, funis, negócios, conversas), os contatos ligados a ela e os
  órfãos. Nada exclusivo da Cone Sul PI. Lê a estrutura; não a edita.
- **Atendente com funis A e B:** só esses dois funis, e neles só os negócios que o modo de visibilidade deixa. As conversas
  do departamento dele. Os contatos desses negócios e conversas.
- **Leitor:** o mesmo alcance do atendente, em leitura, vendo todos os negócios dos funis liberados.

---

## 6. Ligar e desligar o interruptor

**O que é:** `organizations.settings.unit_access.enabled`. Fábrica: **desligado**.

**A trava de pendências se desfez em 2026-12-21 (migration 0285).** O `PATCH /api/v1/settings/unit-access` responde
`409 unit_access_blocked_by_pending_security` enquanto a lista em `lib/visibilidade/pendencias-ativacao.ts` tiver itens; as duas
últimas fecharam: a agenda (`tabelas_filhas_de_contato`, 0284) e a conversa sem departamento (`conversa_sem_departamento`, D-4, 0285).
Para saber o estado sem confiar nesta linha: `grep -n "id:" lib/visibilidade/pendencias-ativacao.ts` (nenhum resultado = vazia).
Ligar ainda exige o isolamento por departamento, a **estrutura completa** (todo número com departamento e funil de entrada, todo
departamento com unidade; senão `409 unit_access_requires_structure`) e a confirmação de quem administra.

**O assistente de ativação** (tela "Acesso por unidade", dentro de Configurações › Atendimento; a rota exata é conferida no P2):
1. Mostra a **prévia**, sem ligar nada: quantas pessoas deixariam de ver quantos funis, negócios e contatos
   (contagens por grupo; não é uma simulação linha a linha).
2. Oferece o atalho **explícito** "liberar todos os funis atuais aos atendentes atuais", para ninguém ficar sem nada.
3. Exige o **isolamento por departamento já ligado** (não liga sozinho).
4. Liga com confirmação; registra no audit (`unit_access.changed`) com antes e depois.

**O que acontece na hora de ligar:** atendente e leitor sem funil liberado deixam de ver funis e negócios; gerente sem
unidade passa a ver só o dado sem unidade; contatos passam a ser vistos pelo vínculo. **Ninguém perde dado nem cadastro.**

**Como desligar:** o mesmo botão (ou `PATCH` com `enabled=false`). **Desligar é sempre permitido**, não passa pela lista de
pendências, e o sistema volta ao comportamento antigo imediatamente. Os cadastros ficam guardados para a próxima vez.

---

## 7. Divergências entre a spec, o código e o que faz sentido

### 7.0 Decisões do dono em 2026-12-14 (valem sobre o resto desta seção)

1. **Conversa segue o número, e o número leva ao funil (D-4).** O número de WhatsApp por onde a mensagem chegou define o
   departamento e o **funil de entrada**. Quem tem acesso a esse funil vê a conversa. Consequência: com o interruptor ligado,
   todo número precisa ter departamento e funil de entrada (o assistente não liga sem isso), e não existe mais "conversa sem
   departamento" visível a todos. Conversa antiga sem funil: só admin.
2. **Avisos seguem o acesso dado pelo admin (D-7).** A pessoa recebe e lê o aviso se, na hora, tem acesso ao funil, ao
   departamento ou à unidade de onde ele veio. Aviso de operação sem origem: só admin.
3. **Sair já correto, sem esconder nada (D-1, D-2, D-3, D-6, D-7, D-11).** Nenhum recurso é desligado para não-admin para
   "passar": cada divergência é corrigida para respeitar a hierarquia (inclui o relatório de atividades, D-2).

4. ~~**A regra de conversa SUBSTITUI a de membro do departamento.**~~ **Retirada pelo dono em 2026-12-22:** quem dá o acesso é
   ser membro do departamento (seção 0). O texto original fica abaixo só como registro.
   ~~Acesso ao funil de entrada do número dá a conversa, sem
   exigir ser membro do departamento. O departamento segue como organização (equipe, rodízio), não como chave de acesso. A
   conversa fica no funil de entrada do número, mesmo que o negócio passe depois para outro funil.~~
5. **Token de API/MCP: só admin cria, e o token lê os dados da organização inteira** (D-5, decidido no P1c em 2026-12-15). Não há token de
   atendente nem de gerente no piloto. O caminho completo fica para depois do piloto (seção "Token de API: caminho completo").
6. **Mantidos como estão:** contato órfão visível a gerente e admin e a quem o cadastrou (D-8); leitor vê todos os negócios dos
   funis liberados (D-10). **Depois do piloto:** `pipeline_moved_department` e o aviso de "gerente perdeu a unidade" (D-9).

As seções abaixo guardam a análise original. Onde uma recomendação diz "esconder" ou "só admin", vale a decisão acima.

Cada item pede uma decisão. Minha recomendação vem primeiro; **nada será mudado sem a resposta**.

**D-1 · Tarefa (`crm_tasks`) é visível à organização inteira.** O inventário 4a diz que ela "já segue conversa/lead por 0254".
Conferi: **não segue**. A policy de leitura é só "é da organização". Com o interruptor ligado, o atendente da Cone Sul lê as
tarefas (títulos, prazos, o que está escrito) de negócios da Montanes.
→ *Recomendo:* tarefa herda do negócio a que está ligada; tarefa só de contato herda do contato; tarefa sem vínculo é de quem a
criou, de quem recebeu e do gerente/admin. Entra no P1 e na lista de pendências.
→ **Feito no P1b (migration 0274).** A tarefa **sem negócio nem contato** é de quem a criou, de quem a recebeu e do **gerente da
unidade de quem criou ou de quem recebeu** (`fn_can_view_task`): gerente de outra unidade não a vê, e criador/responsável sem
unidade nenhuma só a veem eles e o admin. Criador e responsável veem a própria tarefa mesmo com o negócio fora do alcance.

**D-2 · Relatório de atividades (`fn_activity_report`). Medido: respeita o alcance.** A leitura anterior estava errada: a função é
`security invoker` (sem `security definer`) e a policy de SELECT de `crm_lead_activities` herda a visibilidade do card, então a
contagem de quem consulta só soma atividade dos negócios que ele vê. Prova, com o interruptor ligado e desligado:
`tests/invariants/p1d3-relatorio-de-atividade-por-alcance.test.ts`. Nada a esconder.

**D-3 · Participante do negócio não torna o contato visível.** A regra de contato olha o negócio principal e a conversa, não
os participantes. O atendente vê "Fulano (indicador)" na lista do negócio e leva 404 ao abrir.
→ *Recomendo:* o contato de um participante é visível a quem vê o negócio. É uma linha a mais na regra do contato (P1).
→ **Feito no P1d-3 (migration 0280):** a regra do contato passou a olhar os participantes dos negócios que a pessoa vê (`tests/invariants/p1d3-contato-do-participante.test.ts`); a pendência `contato_do_participante_do_negocio` saiu da constante.

**D-4 · Conversa sem departamento atravessa unidades.** Número sem departamento gera conversa sem departamento; a regra manda
mostrá-la a todo gerente e, pelo modo, a todo atendente e leitor, e ela ainda libera o contato. A spec chamou isso de
"falha aberta" para dado antigo, mas no piloto é o caminho mais provável de vazamento.
→ *Recomendo:* o assistente **não liga** enquanto houver número sem departamento, e, ligado, conversa sem departamento só
para admin e gerente sem restrição de unidade... ou, mais simples, só para o admin. Preciso da sua escolha entre as duas.
→ **Feito na migration 0285 (2026-12-21), pela decisão 7.0 item 1:** ligado, a conversa sem departamento, ou de departamento sem
unidade, é só do admin (`tests/invariants/d4-conversa-sem-unidade.test.ts`), e o assistente recusa ligar enquanto houver número
sem departamento ou funil de entrada, ou departamento sem unidade. A pendência `conversa_sem_departamento` saiu da constante.

**D-5 · Token de API e MCP não conhecem funil. → DECIDIDO no P1c (2026-12-15), caminho curto.** Só o administrador cria
token (a rota exige `admin`, e `fn_criar_api_token` recusa quem não é admin da organização), então todo token de pessoa age
os dados que o token lê são os da organização inteira: as ferramentas usam o client de serviço e filtram só por organização
(e por departamento nas conversas), sem a regra de funil, unidade ou contato, e esse é o alcance de um admin, coerente com a
matriz (linha C9). **Cuidado com a leitura de "age como o admin":** o token NÃO herda o papel de quem o criou. O papel vem do
escopo `role:` (sem ele, `agent`) e só decide QUAIS ferramentas ele pode chamar; o alcance de departamento (`department_scope`,
padrão `departments`) só filtra conversas. Tokens criados antes do P1c seguem valendo como estavam (inclusive um
`role:ai_operator` ou `actor:ai_agent` digitado à mão): dívida registrada, sem migration que os normalize. A pendência
`token_e_mcp_sem_funil` saiu da constante por esta decisão escrita, e o invariante `tests/invariants/token-so-admin-cria.test.ts`
a trava: se a criação for aberta a gerente ou atendente, ele reprova com "token de não-admin exige o caminho completo
(actor_user_id + pool sob RLS), ver docs/piloto". O token do agente nativo (`kind = 'runtime'`) não tem dono, é isento em
processo como antes e é recusado por HTTP (401).

### Token de API: caminho completo (pós-piloto)
Necessário antes de qualquer token de não-admin. Desenho:
1. **Ator explícito.** `api_tokens.actor_user_id` (a pessoa que o token representa; padrão: quem o criou). O alcance é o dessa
   pessoa, nunca acima do admin que criou o token. Dono revogado ou rebaixado: o token falha fechado e não vê nada.
2. **Leitura sob RLS, pelo pool.** O app não tem segredo para assinar JWT; usa `getRequestPool()` (`SUPABASE_DB_URL`) com uma
   transação por chamada: `set local role authenticated` + `set_config('request.jwt.claims', '{"sub":"<ator>"}', true)`,
   consultas em SQL (sem `security definer` por ferramenta). Antes: sonda `select pg_has_role(current_user,'authenticated','member')`
   na instalação real; se falso, `grant authenticated to <role>` no kit de atualização. Falha fechada se a sonda falhar.
3. **Escrita.** Antes de gravar, um `select` sob o ator confirma que o alvo é visível; a escrita segue pelo handler.
4. **Teto de papel.** Papel efetivo = o menor entre o do token (`role:` nos escopos) e o do ator, aplicado em `ensureRole`
   (ou por uma claim `app_role_cap` lida por `fn_user_role_in_org`, com a medição de ≤ 300 ms refeita).
5. **Criação.** Escopos e alcance do token não podem passar do papel e do alcance do ator; a regra mora também em
   `fn_criar_api_token`.
6. **Invariantes a escrever:** atendente não lê negócio de funil não liberado; gerente só a sua unidade; ator rebaixado vê o
   que um leitor vê; dono revogado vê nada; interruptor desligado igual a hoje; teto de papel; runtime recusado por HTTP.

**D-6 · Pedidos (`orders`) e capturas de webhook são da organização inteira.** `orders`: qualquer membro lê. Capturas de
webhook: qualquer gerente lê (de todas as unidades). `lgpd_requests` é só do admin, então **não** é vazamento (o inventário
a listava como pendência).
→ *Recomendo:* pedidos herdam do contato; capturas de webhook só para o admin no piloto. Tirar `lgpd_requests` da pendência 3.
→ **Feito no P1b (migration 0274)** para pedidos (herdam o contato; sem contato: só o admin, porque a tabela não guarda unidade, funil nem criador para saber de que unidade é o gerente) e capturas (só admin, com o
interruptor ligado). `lgpd_requests` saiu da pendência 3. O que resta nela: as demais tabelas filhas de contato.

**D-7 · Central de avisos: o gerente vê os avisos de operação de todas as unidades.** Para os tipos "operação"
(roteamento sem responsável, envio travado, acesso removido…), a regra é "gerente ou mais", **sem unidade**. Os outros
tipos sem conversa são da organização inteira. A spec dizia "itens da unidade dele".
→ **Decidido e feito no P1d-3 (migration 0280, o simples do piloto):** aviso COM conversa segue a visibilidade da conversa; aviso de operação SEM conversa é só do admin com o acesso por unidade ligado (desligado, segue como hoje). Prova: `tests/invariants/p1d3-avisos-sem-origem.test.ts`.

**D-8 · Contato órfão visível a todo gerente.** Decidido (Q-6). Num piloto de duas empresas, um contato recém-importado
(sem negócio) aparece para o gerente da outra unidade.
→ *Recomendo manter* (é a decisão do dono e some quando surgir o primeiro negócio), mas confirmo, porque é o mesmo tipo de
risco do D-4.

**D-9 · Pendências de acabamento que afetam a conferência do piloto:** `pipeline_moved_department` e o aviso de "gerente
perdeu a unidade" não existem (a spec os prometia: CA-11 parcial). Não vazam nada, mas o admin muda a estrutura sem aviso.
→ *Recomendo:* ficam para depois do piloto; o P2 mostra a mudança na própria Central de gestão.

**D-10 · O leitor ignora o modo de visibilidade e vê todos os negócios dos funis liberados.** É o que o código faz e o que a
spec descreve (Q-5: "segue o acesso por funil"), mas é mais amplo que o atendente. Só confirmo que é a intenção.

**D-11 · Leitor escreve contato no banco.** As policies de `contacts` (criar e editar) só exigem "é da organização", sem papel;
quem barra o leitor é a rota da API. Um leitor com a chave de sessão falando direto com o banco criaria e editaria contatos
que enxerga. Vale para qualquer interruptor, mas com o piloto o leitor passa a existir de verdade.
→ *Recomendo:* policy de escrita de contato exige papel `agent` ou mais (uma migration pequena, no P1b).
→ **Feito no P1b (migration 0274), com o interruptor ligado ou desligado.** Quem escreve contato sem sessão de papel (ingestão do
WhatsApp, captura de webhook, agente de IA, importações) usa `service_role`/`pg` direto ou rota com `requireRole("agent")`: ver o PR.

**Fora de questão (✅):** só o admin edita funil e acesso (Q-7); cadeia de passagem A→B→C permitida; atendente cadastra
contato com o interruptor ligado; CPF fora do alcance responde só "já existe" na API de sessão.

---

## 8. Como este documento vira teste (P3c)

Cada linha das tabelas 2.1 a 2.3 e 3 tem um **Id** (`E1`, `N5`, `B7`…) e uma coluna **Prova**. No P3a, cada Id vira um
caso de `tests/invariants/matriz-de-acesso.test.ts` com o título começando pelo Id (`it("N5 …")`), e um teste de unidade
confere que **todo Id deste arquivo tem caso** e **todo caso aponta para um Id** — a matriz e a prova não se afastam.
Onde a coluna cita um teste que já existe, ele continua valendo e o caso novo cobre só o que faltava.
