# Decisões transversais — CRM interno Cone Sul

**Para quem é:** quem escreve, revisa ou implementa uma spec SDD (`docs/specs/sdd/`) neste repositório.
**O que é:** as decisões do dono do produto que valem para **mais de uma** issue ou spec. Uma spec **cita** a decisão
pelo ID (ex.: "DT-02") e não a redefine. Decisão nova que afete mais de uma spec **entra primeiro aqui**, num PR
próprio, e só depois na spec.
**Precedência:** se uma spec, o corpo de uma issue ou um comentário antigo divergir deste documento, vale este
documento. A divergência é corrigida na spec (`05-revisao.md`), não aqui.
**Contexto:** a hierarquia Organização → Unidade → Departamento → Funil e a matriz de acesso estão em
[`docs/piloto/hierarquia-e-acesso.md`](../piloto/hierarquia-e-acesso.md). Este documento não a repete.

Formato de cada item: **DECISÃO DO DONO · data · escopo**, seguido da regra e do que ela resolve.

---

## 1. Escopo do produto

### EP-01 · O que o produto é
**DECISÃO DO DONO · 2026-12-16 · produto inteiro**

O CRM é uma **ferramenta interna da Cone Sul**, com as unidades **Cone Sul** e **Montanes**. Ele substitui o
**ChatGuru** (atendimento por WhatsApp) e o **Pipedrive** (funil de negócios) com as funcionalidades selecionadas
neste documento. Não há integração com as duas ferramentas.

### EP-02 · Volume-alvo e desempenho
**DECISÃO DO DONO · 2026-12-16 · toda spec que lê ou lista dados**

| Item | Valor |
|---|---|
| Base de operação | **10 000 conversas por mês** |
| Volume dos testes de desempenho | **30 000 conversas** |
| Lista (caixa de entrada, funil, contatos) | **p95 < 1 s** |
| Relatório e painel | **p95 < 3 s** |
| Condição da medição | como **gerente**, com a **RLS ligada** (interruptor de unidades ligado, como no piloto) |

Toda spec que lê ou lista dados declara no `01-requisitos.md` um requisito não funcional com esses números e um
critério de aceite que os mede. Acima do volume medido, a tela mostra erro explicado, nunca número parcial.

**Limite provisório em vigor (DECISÃO DO DONO · 2026-12-16 · painel e caixa de entrada, #72 e #332).** Continua
valendo o limite aprovado na #72 em 2026-12-15: até **5 000** conversas com o interruptor de unidades ligado e até
**12 000** com ele desligado, com erro explicado acima disso. Ele vale até a segunda frente da #332 terminar. A
spec só é concluída quando a meta desta seção for atingida.

### EP-03 · O que entra para o desligamento do ChatGuru e do Pipedrive
**DECISÃO DO DONO · 2026-12-16 · planejamento**

Entram (nenhum deles bloqueia o piloto):

| Funcionalidade | Issue/spec |
|---|---|
| URA (menu de triagem) e mensagem de ausência | #73 |
| Relatórios de atendimento: espera, atendimento, volume por atendente e por departamento | a abrir |
| Campos personalizados | a abrir |
| Relatórios comerciais com metas e previsão | a abrir |
| E-mail por **endereço de cópia por negócio**, registrado na linha do tempo do negócio | a abrir |

Depois do desligamento: sincronização completa com Gmail.

### EP-04 · O que fica fora
**DECISÃO DO DONO · 2026-12-16 · planejamento**

- **Campanhas e disparo em massa (#74): congelado**, sem previsão. A ferramenta não é usada hoje.
- **Produtos dentro do negócio** (itens, quantidade, preço): fora. O catálogo de produtos existente continua como está.

### EP-05 · Migração
**DECISÃO DO DONO · 2026-12-16 · desligamento**

- Migram **só contatos, empresas e negócios abertos**.
- **Não há importação de conversas.** O histórico fica consultável nas ferramentas antigas até o cancelamento delas.

---

## 2. Decisões transversais

### DT-01 · Departamento da conversa nova
**DECISÃO DO DONO · 2026-12-16 · ingestão, URA (#73), distribuição (#68), transferência**

1. O número de WhatsApp pertence a uma **unidade**.
2. Número com **departamento fixo** → a conversa nasce nesse departamento.
3. Número sem departamento fixo → a **URA** oferece **só os departamentos da unidade do número**.
4. Sem resposta à URA → **fila geral da unidade**.
5. A conversa **só muda de unidade por transferência**.

Resolve: a precedência entre número com departamento (#135), URA (#73) e fila (#68).

> **Pendência de schema (DECISÃO DO DONO · 2026-12-16 · #73).** Hoje o número pertence a **um departamento**, e a
> unidade vem dele (`docs/piloto/hierarquia-e-acesso.md` §1, #135). Para existir um "número da unidade sem
> departamento fixo" (itens 1 e 3), o número precisa poder apontar para a unidade, o que é mudança de schema.
> Ela é proposta e aprovada na #73, antes de qualquer migration. Até lá, vale o item 2 para todo número com
> departamento.

### DT-02 · Nota ao transferir
**DECISÃO DO DONO · 2026-12-16 · transferência (#68, #162)**

- A nota é **obrigatória em toda transferência**, por colega ou por setor, para dar contexto ao próximo atendente.

> **Alterada em 2026-12-17 (DECISÃO DO DONO · spec 68b, #311).** Até 2026-12-16 a nota era obrigatória só quando a
> conversa mudava de **departamento** ou de **unidade**, e **opcional** dentro do mesmo departamento. Fonte: comentário
> "DECISÃO DO DONO · 2026-12-17 · spec 68b" no PR #311.

Resolve: o conflito entre o motivo opcional da #68 e a nota obrigatória da #162.

### DT-03 · Relógio de espera, atendimento e SLA
**DECISÃO DO DONO · 2026-12-16 · lista, painel e relatórios (#68, #72, relatórios de atendimento)**

- Espera, tempo de atendimento e SLA contam **só dentro do expediente do departamento**.
- O relatório mostra **também o tempo corrido**, ao lado.

> **Enquanto não existe expediente por departamento (DECISÃO DO DONO · 2026-12-16 · DT-03 e DT-05).** Hoje o
> expediente é **da organização** (`organizations.settings.business_hours`, spec 67, Q9). Até haver uma definição
> para o expediente do departamento, onde esta e a DT-05 dizem "expediente do departamento" vale o **expediente da
> organização**. O expediente por departamento é uma evolução prevista (spec 67 §4.1) e, quando definido, entra
> primeiro aqui.

### DT-04 · Alcance de relatórios e painel
**DECISÃO DO DONO · 2026-12-16 · painel de supervisão (#72), relatórios**

Relatórios e painel seguem a matriz do piloto, **sem regra nova**:

| Papel | Vê |
|---|---|
| atendente | os próprios atendimentos |
| gerente | a sua unidade |
| admin | tudo |

> **Alinhamento com a Q-1 da spec 72b (DECISÃO DO DONO · 2026-12-18 · #72, https://github.com/itConesul/CRMPI/issues/72#issuecomment-7851292379).** A linha "atendente: os próprios atendimentos" vale para relatórios e listagens. A **tela de Supervisão** não é aberta por atendente: o piso é `manager`, limitado ao alcance autorizado (gerente de uma unidade vê só a sua; gerente de duas vê as duas). Atendente que digita a URL direta não abre o painel (CA-17).

### DT-05 · Distribuição automática
**DECISÃO DO DONO · 2026-12-16 · distribuição (#68)**

- Distribui **só entre atendentes online do departamento** da conversa.
- Ninguém online → a conversa fica na **fila do departamento**, e o **gerente da unidade é avisado**.
- Fora do expediente → **ausência da URA** (DT-01, #73). Expediente: ver a nota da DT-03.

### DT-06 · Banco antes da tela
**DECISÃO DO DONO · 2026-12-16 · toda spec com tela**

Entregar o banco ou a API antes da tela é permitido, mas **a issue da tela nasce junto**, e a spec só passa a
`concluida` com a **tela provada por e2e**.

### DT-07 · Conversa sob IA
**DECISÃO DO DONO · 2026-12-16 · caixa de entrada, painel**

- A conversa conduzida pela IA fica na aba **"Automático"** e **nunca some da lista**.
- A IA está **fora da Fase 1**.

### DT-08 · Doutrina do projeto original
**DECISÃO DO DONO · 2026-12-16 · revisão de PR**

- **Deixam de ser exigidos em PR novo:** white-label e multi-nicho.
- **Continuam exigidos:** a imagem Docker publicada pelo CI, a tripla de migration (arquivo versionado + apêndice no
  `baseline.sql` + linha no `MANIFEST.md`) e o `baseline.sql`.
- **Não se remove código existente** por causa desta decisão.

---

## 3. Regras de processo

### RP-01 · Corpo da issue
**DECISÃO DO DONO · 2026-12-16 · issues com spec**

Depois que a spec existe, o corpo da issue vira **resumo + link** para a spec e para este documento. A decisão fica
**só no `05-revisao.md`** da spec.

### RP-02 · Formato da decisão do dono
**DECISÃO DO DONO · 2026-12-16 · issues e specs**

Toda decisão do dono é registrada como **"DECISÃO DO DONO · data · escopo"**. Aceite do autor ou do revisor não usa
esse formato.

### RP-03 · Critério de aceite de tela
**DECISÃO DO DONO · 2026-12-16 · toda spec com tela**

Toda feature com tela tem **critério de aceite de tela desde o `01-requisitos.md`** (ver DT-06).

### RP-04 · Spec cita as decisões
**DECISÃO DO DONO · 2026-12-16 · toda spec nova**

Spec nova lista no `01-requisitos.md` as DTs e os EPs que usa. Decisão nova que valha para mais de uma spec entra
**primeiro neste documento**.
