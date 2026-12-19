/**
 * A LISTA DE EXCEÇÕES da varredura de visibilidade (T3.4 da #67, `02-design.md` §2.7 e Q-2).
 *
 * **Nasce completa e justificada por categoria, e só encolhe.** A tarefa pedia "lista vazia", e a leitura literal é
 * impossível: medido, ~108 arquivos já leem tabela protegida sem passar pela função. O que "só encolhe" quer dizer
 * na prática é isto: `sistema` e `plataforma` são PERMANENTES e entram por glob (rota de cron nova não exige editar
 * a lista); `pessoa`, `mcp` e `indeterminado` são DÍVIDA, entram por ARQUIVO, e o teste compara a contagem com um
 * TETO gravado, reprovando tanto se ela passar dele quanto se cair abaixo sem o teto ser reduzido.
 *
 * Para tirar uma linha: migre o arquivo (T3.5/T3.6), apague a entrada e BAIXE o teto no mesmo commit.
 * Para acrescentar: não acrescente. Um arquivo novo que lê conversa tem de usar `lib/visibilidade/`.
 *
 * **`classificada` (T3.5, Q-1 da #67) é a terceira espécie, e é PERMANENTE como `sistema`, mas por ARQUIVO como a dívida.**
 * É a rota de pessoa que lê com admin/`pg` e NÃO precisa da função, porque uma propriedade a dispensa: ela já provou pela
 * SESSÃO que a pessoa vê a entidade antes de ler os filhos (`sessao-primeiro`), ou só admite `manager`+ (`papel-minimo`).
 * Aplicar a função ali seria segunda defesa sobre a RLS ou sobre o papel. Não tem teto, e por isso exige MAIS que a dívida:
 * (1) motivo; (2) a propriedade; (3) o ARQUIVO DE TESTE que a prova, que tem de existir; (4) as LEITURAS que o analisador
 * acusa no arquivo, fixas por forma e tabela. Classificar por arquivo esconderia a chamada admin acrescentada depois; com as
 * leituras fixas, uma leitura nova muda o conjunto e reprova até ser classificada de novo. Ver `conferirClassificada`.
 *
 * **`alcance-do-token` (T3.6, T6):** os arquivos que o MCP chama saíram da dívida `mcp` (teto 0) por esta propriedade. O
 * analisador não segue o client recebido por parâmetro, então as leituras seguem acusadas e ficam FIXAS aqui, com o teste.
 *
 * Medido em `55991ea` (develop, 2026-11-30). A contagem de chamadas está em `05-revisao.md`.
 *
 * **O teto SUBIU de 41 para 45 no review do #160.** Três linhas são dívida REVELADA, não nova, e a quarta veio do #163
 * (`lib/conversations/visita-do-gestor.ts`, client por parâmetro, chamado só de `messages/_handler.ts`, que é compartilhado
 * com o MCP; lê só o titular da conversa para o gestor, e sai da lista quando o chamador for classificado). As três reveladas: o analisador deixava de ver SQL em
 * arquivo que não importa `pg` (o pool compartilhado `getRequestPool()`), e três arquivos já liam tabela protegida sem constar
 * de lugar nenhum (`ai/cases/[id]/reply`, `conversations/[id]/draft-reply`, `lib/atendimento/fronteira-server.ts`).
 */

export type Categoria = "sistema" | "plataforma" | "pessoa" | "mcp" | "indeterminado" | "classificada";

export interface EntradaPorArquivo {
  arquivo: string;
  categoria: Exclude<Categoria, "plataforma"> | "plataforma";
  /** Por que o arquivo está aqui. Obrigatório. */
  motivo: string;
  /** Quem tira a linha da lista (a tarefa que a migra). Obrigatório para a dívida. */
  destino?: string;
}

export interface EntradaPorGlob {
  /** Prefixo de diretório (termina em `/`) ou arquivo único. */
  prefixo: string;
  categoria: "sistema" | "plataforma";
  motivo: string;
}

/** Uma leitura que o analisador acusa num arquivo classificado: a forma e a tabela (`null` quando a tabela é variável). SEM número de linha: a linha anda. */
export interface LeituraFixa {
  forma: "admin" | "indeterminado-tabela" | "pg" | "embutida" | "indeterminado";
  tabela: string | null;
}

export interface EntradaClassificada {
  arquivo: string;
  categoria: "classificada";
  /** Por que o arquivo dispensa a função. Obrigatório. */
  motivo: string;
  /** `sessao-primeiro`: lê pela sessão a entidade que dá acesso, e só depois usa admin/`pg`. `papel-minimo`: só `papelMinimo`+ chega à leitura. `alcance-do-token` (T3.6, T6): no caminho do MCP o alcance é aplicado antes ou na própria consulta, ou nada de conversa sai. */
  propriedade: "sessao-primeiro" | "papel-minimo" | "alcance-do-token";
  /** Obrigatório em `papel-minimo`: o papel mínimo da rota. `viewer` e `agent` não dispensam a função. */
  papelMinimo?: "manager" | "admin";
  /** O teste que PROVA a propriedade (ordem sessão→admin; papel mínimo). Caminho a partir da raiz; tem de existir. */
  teste: string;
  /** As leituras que o analisador acusa no arquivo. Conjunto fixo: leitura nova reprova até ser classificada. */
  leituras: readonly LeituraFixa[];
}

/** Permanentes. Entram por prefixo; o arquivo NÃO pode autenticar pessoa (`requireRole`/`loadAuthUser`), ver o teste. */
export const GLOBS: readonly EntradaPorGlob[] = [
  { prefixo: "app/api/v1/cron/", categoria: "sistema", motivo: "cron: processo sem pessoa, autenticado por segredo" },
  { prefixo: "app/api/v1/webhooks/", categoria: "sistema", motivo: "webhook: processo sem pessoa, autenticado por assinatura ou token de caminho" },
  { prefixo: "workers/", categoria: "sistema", motivo: "worker: processo sem pessoa" },
  { prefixo: "lib/agent-engine/", categoria: "sistema", motivo: "motor do agente: roda por evento, sem pessoa" },
  { prefixo: "lib/followup/", categoria: "sistema", motivo: "motor de follow-up: roda por cron e por evento (a exceção que serve pessoa está por arquivo)" },
  { prefixo: "lib/ai/dispatcher/", categoria: "sistema", motivo: "despachante de IA: roda por evento, sem pessoa" },
  { prefixo: "lib/ai/runtime/", categoria: "sistema", motivo: "runtime do agente: roda por evento, sem pessoa" },
  { prefixo: "lib/ai/handoff/", categoria: "sistema", motivo: "orquestrador de handoff: roda no turno do agente, sem pessoa" },
  { prefixo: "lib/ai/rag/ingest/", categoria: "sistema", motivo: "ingestão de RAG: processo sem pessoa" },
  { prefixo: "lib/routing/", categoria: "sistema", motivo: "roteamento/distribuição: worker, sem pessoa" },
  { prefixo: "lib/relogio/", categoria: "sistema", motivo: "relógio de lembretes: roda por cron" },
  { prefixo: "lib/waha/", categoria: "sistema", motivo: "ingestão do WhatsApp: webhook, sem pessoa" },
  { prefixo: "lib/escalacao/", categoria: "sistema", motivo: "escalação e retomada: roda no turno do agente e por cron" },
  { prefixo: "lib/event-log/", categoria: "sistema", motivo: "fila de eventos: consumida por worker" },
  { prefixo: "lib/dev/", categoria: "sistema", motivo: "ferramenta de desenvolvimento local, fora do caminho de produção" },
  { prefixo: "lib/leads/nascimento-do-lead.ts", categoria: "sistema", motivo: "nascimento do lead: roda na ingestão da mensagem (webhook), sem pessoa; lê a conversa só para achar o número e a entrada dele (spec 263, PR6)" },
  { prefixo: "lib/mensagens-agendadas/portas.ts", categoria: "sistema", motivo: "disparador de mensagem agendada (#71, spec B): roda por cron, sem pessoa; lê a conversa pela organização da PRÓPRIA linha agendada e, antes de enviar, reaplica podeVerConversa ao autor (autorAindaAtende, CA-35)" },
  { prefixo: "lib/lgpd/export-collector.ts", categoria: "sistema", motivo: "exportação do titular (LGPD), executada pelo job de LGPD; `02-design.md` §1 da T3.4 já a classificou assim" },
  { prefixo: "lib/leads/agent-stage-sync.ts", categoria: "sistema", motivo: "sincroniza a etapa do negócio com o estado do agente: roda no turno do agente, sem pessoa; escopo por organização e pelo lead do turno (P1d-3: classificado na varredura de card, funil e etapa)" },
  { prefixo: "lib/leads/handoff-stage-move.ts", categoria: "sistema", motivo: "move o negócio de etapa no handoff: chamado só pelo orquestrador (lib/ai/handoff/orchestrator.ts), sem pessoa (P1d-3: classificado na varredura de card, funil e etapa)" },
  { prefixo: "lib/leads/agent-activity.ts", categoria: "sistema", motivo: "atividade do agente no negócio do contato: chamado só por lib/leads/veto-activity.ts, no turno do agente, sem pessoa (P1d-3: classificado na varredura de card, funil e etapa)" },
  { prefixo: "lib/notifications/push.handler.ts", categoria: "sistema", motivo: "consumidor de event_log (push web): processo sem pessoa; filtra a organização da linha do evento (P1d-3: classificado na varredura de card, funil e etapa)" },
  { prefixo: "lib/conversoes/envio.handler.ts", categoria: "sistema", motivo: "consumidor de event_log (conversão para anúncios): processo sem pessoa; filtra a organização da linha do evento (P1d-3: classificado na varredura de card, funil e etapa)" },
  { prefixo: "lib/automation/engine.ts", categoria: "sistema", motivo: "motor de automação: roda por evento e por cron (a rota de reenvio, `classificada` manager+, só o chama) (P1d-3: classificado na varredura de card, funil e etapa)" },
  { prefixo: "app/api/v1/admin/", categoria: "plataforma", motivo: "`requirePlatformAdmin`: a função SQL já devolve `true` para platform admin" },
];

const CHAMADOR = "classificar o chamador: quem passa o client decide se é pessoa, sistema ou MCP";

/** DÍVIDA. Por arquivo. Só diminui. */
export const POR_ARQUIVO: readonly EntradaPorArquivo[] = [
  // ── indeterminado: o client chega por parâmetro (ou é criado no arquivo, sem se saber quem chama). NÃO é seguro.
  ...[
    "app/api/v1/agenda/agendamentos/_handler.ts",
    "lib/agenda/consulta.ts",
    "lib/agenda/google/calendar-executor.ts",
    "lib/agenda/protecao-followup.ts",
    "lib/ai/budget/check.ts",
    "lib/ai/elegibilidade/consulta-pg.ts",
    "lib/ai/elegibilidade/consulta-supabase.ts",
    "lib/ai/inbox-destino.ts",
    "lib/atendimento/aviso-caso-obsoleto.ts",
    "lib/atendimento/fronteira-server.ts",
    "lib/atendimento/origem-automacao.ts",
    "lib/atendimento/origem-mensagem.ts",
    "lib/automation/desfecho-do-envio.ts",
    "lib/channels/meta/ingest.ts",
    "lib/channels/zernio/avisos.ts",
    "lib/channels/zernio/ingest.ts",
    "lib/contacts/proposta-de-dado.ts",
    "lib/conversations/visita-do-gestor.ts",
    "lib/followup/intervencao.ts",
    "lib/leads/radar-de-risco.ts",
    "lib/leads/reactivation.ts",
    "lib/leads/risk-seed.ts",
    "lib/leads/score-writer.ts",
    "lib/lgpd/cascata.ts",
    "lib/operacao/marcadores-e-time.ts",
  ].map((arquivo): EntradaPorArquivo => ({
    arquivo,
    categoria: "indeterminado",
    motivo: "client por parâmetro (ou criado no arquivo): o AST local não resolve quem chama",
    destino: CHAMADOR,
  })),
  // ── P1d-3: card, funil e etapa entram na varredura (decisão do dono, 2026-12-17). Cada arquivo abaixo foi classificado; o motivo diz como.
    { arquivo: "app/actions/onboarding/montarQuadro.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: admin, só do onboarding: a organização vem da sessão validada da página e todo filtro é explícito; só toca o funil e as etapas da própria organização", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "app/api/v1/ai/followup-flows/[id]/publish/route.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: requireRole(manager) antes do client admin; a leitura é de etapa por id da própria organização, para validar o fluxo que se publica", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "app/api/v1/companies/_handler.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: client de SESSÃO (RLS de card vale): a lista de negócios das empresas só traz o que a pessoa vê", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "app/api/v1/pipelines/_funis.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: client de SESSÃO (RLS vale), como diz o próprio cabeçalho: lê os funis e conta dependências do funil que a pessoa já vê", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "app/api/v1/pipelines/_handler.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: client de SESSÃO: a lista de funis já filtra por fn_can_view_pipeline (comentário na origem)", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "lib/acesso/vinculos.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: client de SESSÃO: só o admin concede acesso a funil/unidade (rotas team/* e pipelines/[id]/access|department)", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "lib/ai/agents/escopo.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: client de SESSÃO das rotas de agentes (manager+): valida que os funis do escopo pertencem à organização", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "lib/ai/agents/first-publication.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: admin no onboarding e no reconcile (manager+): escolhe o funil de entrada padrão da própria organização, sem chute", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "lib/automation/handoff-regras.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: rotas automation-rules (manager+) com client de SESSÃO: valida funil e etapa de destino da regra", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "lib/conversoes/estado-da-conexao.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: tela de conversões (admin): lê o título do negócio embutido em ad_conversion_dispatches da própria organização", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "lib/inbox/atividade-de-comando.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: admin com a organização do cookie, para gravar a atividade do comando (claim/release/transfer) que a pessoa já executou; ressalva: lê funil do contato por org+contato", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "lib/instalacao/retrato.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: retrato da instalação (contagens para o onboarding e para o admin): só contagem de funis da organização", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "lib/leads/appointment-stage-move.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: move o negócio no agendamento: chamado por agenda/agendamentos/_handler.ts, que valida a pessoa e o contato antes", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "lib/leads/criar-negocio.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: cria o negócio: chamado só por leads/_handler.ts, que valida a pessoa e o funil pela sessão antes", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "lib/leads/encerramento.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: ganhar/perder negócio: chamado por leads/[id]/win|lose (a rota lê o negócio pela SESSÃO antes) e pela tool MCP crm_close_demand (exceção consciente D-5, token do admin)", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "lib/leads/participantes.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: participantes do negócio: as rotas leem o negócio pela SESSÃO antes de chamar", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "lib/leads/stage-operations.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: etapas do funil: rotas pipelines/[id]/stages (admin/gerente com a RLS de funil) e tool MCP operacao (token do admin, D-5)", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "lib/mcp/tools/leads.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: tool MCP: token só do admin e dados da organização inteira (P1c, D-5); a leitura é de etapa por id", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "lib/mcp/tools/retencao.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: tool MCP: token só do admin e dados da organização inteira (P1c, D-5); reativação por lead_id é exceção consciente", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "lib/operacao/entradas-automaticas.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: configuração de entradas automáticas (admin, webhook-sources): valida funil e etapa de destino", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "lib/operacao/modelos-de-mensagem.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: tool MCP de operação (token do admin, D-5): lê o título do negócio para montar o modelo", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
    { arquivo: "lib/visibilidade/carregar.ts", categoria: "indeterminado", motivo: "P1d-3, classificado um a um: o próprio carregador de alcance: lê funis por organização para montar o contexto de visibilidade", destino: "classificado em docs/piloto/p1d-lista.md (d); sai se o chamador passar a ser classificada" },
];

/**
 * PERMANENTES, por arquivo, SEM teto. Nasce vazia: a T3.5 (PR 2) a preenche, uma rota por commit, cada uma com o teste da
 * propriedade. O que a faz entrar aqui não é conveniência: ver o cabeçalho deste arquivo e `conferirClassificada`.
 */
export const CLASSIFICADAS: readonly EntradaClassificada[] = [
  {
    arquivo: "app/api/v1/ai/operator-metrics/route.ts",
    categoria: "classificada",
    motivo: "só manager+: o requireRole(manager) vem antes de o client admin ser criado; lê event_log (só do servidor) para contar turnos do Operador",
    propriedade: "papel-minimo",
    papelMinimo: "manager",
    teste: "app/api/v1/ai/operator-metrics/route.test.ts",
    leituras: [{ forma: "admin", tabela: "event_log" }],
  },
  {
    arquivo: "app/api/v1/ai/usage/route.ts",
    categoria: "classificada",
    motivo: "só manager+: o requireRole(manager) vem antes de o client admin ser criado; o admin lê event_log só para contar handoffs por dia (select created_at, agregado, sem conteúdo); messages é lida pela sessão",
    propriedade: "papel-minimo",
    papelMinimo: "manager",
    teste: "app/api/v1/ai/usage/route.test.ts",
    leituras: [{ forma: "admin", tabela: "event_log" }],
  },
  {
    arquivo: "app/api/v1/automation-rules/runs/[runId]/resend/route.ts",
    categoria: "classificada",
    motivo: "só manager+: o requireRole(manager) vem antes de qualquer client admin; lê event_log com select(*) (o payload guarda trecho de mensagem) para reenviar o webhook",
    propriedade: "papel-minimo",
    papelMinimo: "manager",
    teste: "app/api/v1/automation-rules/runs/[runId]/resend/route.test.ts",
    leituras: [{ forma: "admin", tabela: "event_log" }],
  },
  {
    arquivo: "app/api/v1/ai/evolution/route.ts",
    categoria: "classificada",
    motivo: "só manager+: o requireRole(manager) vem antes de o client admin ser criado; o admin lê as três tabelas só-do-servidor (event_log, ai_router_decisions, lead_state_transitions), por tabela em variável, e nenhuma é conversa",
    propriedade: "papel-minimo",
    papelMinimo: "manager",
    teste: "app/api/v1/ai/evolution/route.test.ts",
    leituras: [{ forma: "indeterminado-tabela", tabela: null }],
  },
  {
    arquivo: "app/api/v1/channel-sessions/[id]/route.ts",
    categoria: "classificada",
    motivo: "a leitura acusada é a contagem de loadDeletionImpact (conversations e messages do canal INTEIRO, com client admin), alcançável só por ?impact=1 e pelo DELETE, e os dois exigem admin: o requireRole(admin) vem antes de o client admin ser criado (Q-6, decisão do dono em 2026-12-03). O health check sem ?impact=1 não lê com admin",
    propriedade: "papel-minimo",
    papelMinimo: "admin",
    teste: "app/api/v1/channel-sessions/[id]/route.test.ts",
    leituras: [{ forma: "indeterminado-tabela", tabela: null }, { forma: "admin", tabela: "crm_pipelines" }, { forma: "admin", tabela: "crm_stages" }],
  },
  {
    arquivo: "app/api/v1/ai/budget/route.ts",
    categoria: "classificada",
    motivo: "a única leitura acusada é a do PATCH (retratarAvisos, agent_inbox_items por admin), que exige admin: o requireRole(admin) vem antes de o client admin ser criado; o GET é manager e não cria client admin",
    propriedade: "papel-minimo",
    papelMinimo: "admin",
    teste: "app/api/v1/ai/budget/route.test.ts",
    leituras: [{ forma: "admin", tabela: "agent_inbox_items" }],
  },
  {
    arquivo: "app/api/v1/ai/agents/[id]/versions/[vid]/test/route.ts",
    categoria: "classificada",
    motivo: "só admin: o requireRole(admin) vem antes de o client admin ser criado; o admin insere o run de teste (dry run) em ai_agent_runs, que nao tem conversa",
    propriedade: "papel-minimo",
    papelMinimo: "admin",
    teste: "app/api/v1/ai/agents/[id]/versions/[vid]/test/route.test.ts",
    leituras: [{ forma: "admin", tabela: "ai_agent_runs" }],
  },
  {
    arquivo: "app/api/v1/agenda/agendamentos/[id]/route.ts",
    categoria: "classificada",
    motivo: "le calendar_appointments pela SESSAO (a RLS vale) e so depois usa admin para o recibo e o followup, por id de uma linha que a pessoa provou ver",
    propriedade: "sessao-primeiro",
    teste: "app/api/v1/agenda/agendamentos/[id]/route.test.ts",
    leituras: [{ forma: "admin", tabela: "followup_enrollments" }, { forma: "admin", tabela: "job_queue" }],
  },
  {
    arquivo: "app/api/v1/conversations/[id]/draft-reply/route.ts",
    categoria: "classificada",
    motivo: "le a conversa pela SESSAO (a RLS vale) e responde 404 se ela a esconde; so depois le ai_reply_drafts por pg, com o id da linha provada",
    propriedade: "sessao-primeiro",
    teste: "app/api/v1/conversations/[id]/draft-reply/route.test.ts",
    leituras: [{ forma: "pg", tabela: "ai_reply_drafts" }],
  },
  {
    arquivo: "app/api/v1/contacts/_handler.ts",
    categoria: "classificada",
    motivo: "a leitura é a prévia da última conversa, anexada ao contato; o REST lê pela sessão e as duas ferramentas do MCP montam a resposta campo a campo, sem a prévia",
    propriedade: "alcance-do-token",
    teste: "lib/mcp/tools/contacts.alcance.test.ts",
    leituras: [
      { forma: "indeterminado", tabela: "conversations" },
    ],
  },
  {
    arquivo: "app/api/v1/conversations/_handler.ts",
    categoria: "classificada",
    motivo: "pelo MCP, a lista filtra o alcance na própria consulta (filtroDeAlcance) e a leitura por id vem depois da guarda da ferramenta; o PATCH só é chamado pelo REST, com a sessão",
    propriedade: "alcance-do-token",
    teste: "app/api/v1/conversations/_handler.alcance.test.ts",
    leituras: [
      { forma: "indeterminado", tabela: "conversations" },
      { forma: "indeterminado", tabela: "conversations" },
      { forma: "indeterminado", tabela: "conversations" },
      { forma: "indeterminado", tabela: "conversations" },
      { forma: "indeterminado", tabela: "conversations" },
    ],
  },
  {
    arquivo: "app/api/v1/leads/_handler.ts",
    categoria: "classificada",
    motivo: "lê só atividade stage_changed, que não é conversacional, e não devolve o que leu (o lead segue a dimensão sem setor). P1d-3: as leituras de crm_leads/crm_stages chegam por client PARAMETRIZADO: o da SESSÃO (a RLS de card e funil vale) ou o do TOKEN, que só o admin cria e lê a organização inteira (P1c, D-5); fixadas aqui, e leitura nova reprova até ser classificada",
    propriedade: "alcance-do-token",
    teste: "app/api/v1/leads/_handler.alcance.test.ts",
    leituras: [
      { forma: "indeterminado", tabela: "crm_lead_activities" },
      ...Array.from({ length: 11 }, () => ({ forma: "indeterminado" as const, tabela: "crm_leads" })),
      ...Array.from({ length: 3 }, () => ({ forma: "indeterminado" as const, tabela: "crm_stages" })),
    ],
  },
  {
    arquivo: "app/api/v1/messages/_handler.ts",
    categoria: "classificada",
    motivo: "pelo MCP, o histórico e o envio vêm depois da guarda da conversa na ferramenta; os outros chamadores são o REST (sessão) e processos do sistema",
    propriedade: "alcance-do-token",
    teste: "lib/mcp/tools/messages.alcance.test.ts",
    leituras: [
      { forma: "indeterminado", tabela: "messages" },
      { forma: "indeterminado", tabela: "messages" },
      { forma: "indeterminado", tabela: "messages" },
      { forma: "indeterminado", tabela: "messages" },
      { forma: "indeterminado", tabela: "messages" },
      { forma: "indeterminado", tabela: "messages" },
      { forma: "indeterminado", tabela: "messages" },
      { forma: "indeterminado", tabela: "messages" },
      { forma: "indeterminado", tabela: "messages" },
      { forma: "indeterminado", tabela: "messages" },
      { forma: "indeterminado", tabela: "messages" },
      { forma: "indeterminado", tabela: "messages" },
      { forma: "indeterminado", tabela: "conversations" },
      { forma: "indeterminado", tabela: "conversations" },
    ],
  },
  {
    arquivo: "lib/mcp/tools/governance.ts",
    categoria: "classificada",
    motivo: "assign e manage_tags conferem a conversa contra o alcance antes de qualquer escrita",
    propriedade: "alcance-do-token",
    teste: "lib/mcp/tools/governance.alcance.test.ts",
    leituras: [
      { forma: "indeterminado", tabela: "conversations" },
      { forma: "indeterminado", tabela: "conversations" },
      { forma: "indeterminado-tabela", tabela: null },
    ],
  },
  {
    arquivo: "lib/mcp/tools/handoff.ts",
    categoria: "classificada",
    motivo: "o handoff confere a conversa contra o alcance antes de qualquer efeito; as leituras seguintes são da mesma conversa",
    propriedade: "alcance-do-token",
    teste: "lib/mcp/tools/handoff.alcance.test.ts",
    leituras: [
      { forma: "indeterminado", tabela: "conversations" },
      { forma: "indeterminado", tabela: "conversations" },
      { forma: "indeterminado", tabela: "conversations" },
      { forma: "indeterminado", tabela: "crm_leads" }, // P1d-3: o negócio da conversa transferida; token só do admin (P1c, D-5)
    ],
  },
  {
    arquivo: "app/api/v1/ai/inbox/[id]/route.ts",
    categoria: "classificada",
    motivo: "a sessão (RLS) prova que vê o aviso antes de o client admin atualizá-lo; a sessão não tem UPDATE na tabela",
    propriedade: "sessao-primeiro",
    teste: "tests/unit/rotas-admin-so-o-que-se-ve.test.ts",
    leituras: [{ forma: "admin", tabela: "agent_inbox_items" }],
  },
  {
    arquivo: "app/api/v1/ai/inbox/resolve-all/route.ts",
    categoria: "classificada",
    motivo: "os ids resolvidos saem da consulta pela sessão (RLS); o client admin só atualiza esses",
    propriedade: "sessao-primeiro",
    teste: "tests/unit/rotas-admin-so-o-que-se-ve.test.ts",
    leituras: [{ forma: "admin", tabela: "agent_inbox_items" }],
  },
  {
    arquivo: "app/api/v1/demandas/[id]/route.ts",
    categoria: "classificada",
    motivo: "a sessão (RLS) prova que vê a demanda antes de o client admin escrever ou encerrar",
    propriedade: "sessao-primeiro",
    teste: "tests/unit/rotas-admin-so-o-que-se-ve.test.ts",
    leituras: [{ forma: "admin", tabela: "demandas" }],
  },
];

/**
 * O TETO. A contagem de entradas por arquivo, por categoria, tem de ser EXATAMENTE esta: acima, alguém acrescentou
 * dívida; abaixo, alguém pagou e não baixou o teto (a dívida encolheu: atualize a linha).
 */
export const TETO = { pessoa: 0, mcp: 0, indeterminado: 47 } as const;
