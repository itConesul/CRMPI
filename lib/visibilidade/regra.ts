/**
 * Quem pode ver o quê, para código de SERVIDOR que roda sem RLS (T3.4 da #67,
 * `docs/specs/sdd/67-t3-4-filtro-de-setor-no-servidor/`).
 *
 * PURO: sem banco, sem client, sem DOM. A leitura do ator fica em `carregar.ts`, e as traduções
 * para consulta em `filtros.ts` (o padrão de `lib/expediente/`: regra pura × leitura).
 *
 * **Fonte da verdade é o SQL** (`fn_can_view_conversation`, `supabase/baseline.sql:5522`, e
 * `fn_can_view_lead`, `:5706`). Este arquivo é o ESPELHO, e quem o vigia é o invariante
 * `tests/invariants/visibilidade-ts-igual-sql.test.ts`: duplicar uma regra tem custo permanente de
 * paridade, e a prova de que as duas concordam é o que o paga (anti-pattern 2 do `CLAUDE.md`).
 *
 * Por que isto existe: o client admin (`service_role`) NÃO passa pela RLS, e chamar a função SQL com ele
 * devolve `false` para tudo (`auth.uid()` é nulo) — medido na spec. Rota que serve uma pessoa com client
 * admin precisa aplicar a regra no código, e é esta.
 *
 * **Limite declarado: o platform admin.** As duas funções SQL devolvem `true` primeiro para platform admin
 * (`fn_is_platform_admin()`), e este espelho NÃO tem esse ator, por desenho (§2.2b da spec): ele chega à rota de pessoa
 * como papel EFETIVO pela sessão de suporte (`requireRole`), e as rotas de plataforma são isentas na varredura. A diferença
 * é para o lado RESTRITIVO (aqui nega onde o banco libera); o invariante `visibilidade-ts-igual-sql` registra o caso.
 *
 * Duas formas de uso, e as duas têm de dar o mesmo conjunto: `podeVer*` decide sobre UMA linha já lida;
 * `regraEfetiva` entrega a regra como dados puros para `filtros.ts` traduzir em filtro de consulta.
 * Para LISTAR, use o filtro: filtrar depois do `select` vaza `total` e deixa a página curta.
 */
import type { Role } from "@/lib/auth/types";

/** `organizations.settings.visibility_mode`. Mesmo vocabulário de `VISIBILITY_MODES` (`lib/schemas/routing.ts`). */
export type ModoDeVisibilidade = "all" | "own_and_unassigned" | "own";

/**
 * Quem pergunta. `papel` é o EFETIVO (o que `requireRole` devolve, já resolvido para sessão de suporte),
 * nunca recalculado aqui. `papel: null` é "sem papel na organização" e NEGA tudo, como a função SQL.
 *
 * `sistema` é processo sem pessoa (cron, webhook, worker, motor do agente) e **exige o motivo**: é a
 * isenção declarada, no mesmo espírito de `expediente: { isenta: "<motivo>" }`.
 *
 * `token` é o MCP por HTTP (T3.6, `docs/specs/sdd/67-t3-6-mcp-com-departamento/02-design.md` §2.2): não tem usuário, então
 * `visibility_mode` NÃO se aplica e o papel do token não amplia o que ele VÊ. O `alcance` vem da LINHA do token
 * (`api_tokens.department_scope` e `api_token_departments`), nunca dos `scopes` — que são texto livre de quem cria o token.
 */
export type AtorDeVisibilidade =
  | {
      tipo: "usuario";
      userId: string;
      organizationId: string;
      papel: Role | null;
      setores: readonly string[];
      /**
       * Spec 263 (unidades). SÓ vale com `ctx.unidadesLigado`; desligado, nada disto é lido.
       *  - `setoresDoGerente`: os departamentos que o GERENTE alcança (os de unidade dele e os sem unidade). Ausente com o
       *    interruptor ligado = lista vazia: falha FECHADA (só a conversa sem setor).
       *  - `funis`: os funis que a pessoa vê (gerente: os dos departamentos que alcança, mais o funil sem departamento;
       *    atendente e viewer: os de `user_pipeline_access`). Ausente com o interruptor ligado = nenhum funil.
       *  `admin` não depende de nenhum dos dois.
       */
      setoresDoGerente?: readonly string[];
      funis?: readonly string[];
      /**
       * D-4 (migration 0285): os departamentos da organização que TÊM unidade. Com o interruptor ligado, a conversa fora deles
       * (sem departamento, ou de departamento sem unidade) é só do admin. Ausente com o interruptor ligado = lista vazia: falha
       * FECHADA (nenhuma conversa para quem não é admin).
       */
      setoresComUnidade?: readonly string[];
      /**
       * Migration 0286: com o isolamento por departamento ligado e o acesso por unidade DESLIGADO, os funis que o atendente ou
       * leitor vê: os dos departamentos de que é membro e os sem departamento. Ausente nesse caso = nenhum (falha fechada).
       */
      funisDoSetor?: readonly string[];
    }
  | { tipo: "sistema"; motivo: string }
  | { tipo: "token"; tokenId: string; organizationId: string; alcance: AlcanceDoToken };

/** `organizacao`: a empresa inteira (só por escolha explícita). `{ setores }`: só os setores escolhidos; lista vazia = só o sem setor. */
export type AlcanceDoToken = "organizacao" | { setores: readonly string[] };

export interface ContextoDaOrganizacao {
  modo: ModoDeVisibilidade;
  /** `organizations.settings.department_isolation.enabled`. Ausente = desligado (Q-3 da T3.4). */
  setorLigado: boolean;
  /**
   * `organizations.settings.unit_access.enabled` (spec 263). Ausente = desligado: a regra é a de antes. Só o booleano
   * `true` liga. É opcional para os chamadores e testes anteriores a ele, que continuam valendo sem mudança.
   */
  unidadesLigado?: boolean;
}

export interface ConversaParaDecidir {
  assignedToUserId: string | null;
  departmentId: string | null;
}

export interface LeadParaDecidir {
  ownerUserId: string | null;
  /** Funil do card (spec 263). Obrigatório para a decisão quando `unidadesLigado`; ausente nega para quem depende de funil. */
  pipelineId?: string | null;
}

/**
 * A regra normalizada. Os renderizadores (`filtros.ts`) só traduzem esta estrutura; nenhum deles
 * reimplementa a regra, e é o que impede as três formas de divergir.
 *
 * `filtrada` lê-se: visível = (linha cujo dono é `donoId`) OU (o setor da linha passa em `setores` E o
 * `modo` deixa passar). `setores === null` não restringe por setor; `setores` com itens restringe a
 * "sem setor OU num destes" (a linha sem setor sempre passa: Q10 e decisão C).
 *   - `modo: "tudo"`     — qualquer dono;
 *   - `modo: "sem_dono"` — só linha sem dono;
 *   - `modo: "nada"`     — ninguém além do próprio `donoId`.
 */
export type RegraEfetiva =
  | { tipo: "tudo" }
  | { tipo: "nada" }
  | {
      tipo: "filtrada";
      donoId: string | null;
      modo: "tudo" | "sem_dono" | "nada";
      setores: readonly string[] | null;
      /** D-4: se presente, a conversa só passa com setor E dentro desta lista, ANTES do dono (espelho da linha do SQL). */
      exigeSetor?: readonly string[];
    };

export type DimensaoDaRegra = "conversa" | "lead";

function exigeMotivo(ator: AtorDeVisibilidade): void {
  if (ator.tipo === "sistema" && (typeof ator.motivo !== "string" || ator.motivo.trim() === "")) {
    throw new Error("ator de visibilidade `sistema` exige `motivo`: declare por que não há pessoa aqui");
  }
}

/**
 * Normaliza o ator numa regra. Ordem idêntica à de `fn_can_view_conversation`: papel ausente nega;
 * `viewer`/`manager`/`admin` veem; o dono vê; senão o `visibility_mode`. O setor entra só quando o
 * interruptor está ligado e só na dimensão `conversa` (o lead não tem setor: espelho de `fn_can_view_lead`).
 *
 * `ai_operator` NÃO está na lista do banco (não é usuário, `lib/auth/types.ts`): cai no ramo do `agent`,
 * como o SQL faria.
 */
export function regraEfetiva(
  ator: AtorDeVisibilidade,
  ctx: ContextoDaOrganizacao,
  dimensao: DimensaoDaRegra = "conversa",
): RegraEfetiva {
  exigeMotivo(ator);
  if (ator.tipo === "sistema") return { tipo: "tudo" };
  if (ator.tipo === "token") {
    // Isolamento desligado, empresa inteira ou dimensão sem setor (lead): vê como hoje. Ligado e restrito: a conversa sem setor
    // ou de um dos setores do token, em qualquer modo e de qualquer dono (o token não tem dono).
    if (!ctx.setorLigado || dimensao !== "conversa" || ator.alcance === "organizacao") return { tipo: "tudo" };
    return { tipo: "filtrada", donoId: null, modo: "tudo", setores: ator.alcance.setores };
  }

  const { papel } = ator;
  if (papel === null) return { tipo: "nada" };
  const base = regraDoUsuario(ator, ctx, dimensao);
  // D-4 (0285): com o interruptor de unidades ligado, só o admin vê conversa fora de departamento com unidade.
  if (papel === "admin" || ctx.unidadesLigado !== true || dimensao !== "conversa" || base.tipo === "nada") return base;
  const exigeSetor = ator.setoresComUnidade ?? [];
  if (base.tipo === "tudo") return { tipo: "filtrada", donoId: null, modo: "tudo", setores: null, exigeSetor };
  return { ...base, exigeSetor };
}

function regraDoUsuario(
  ator: Extract<AtorDeVisibilidade, { tipo: "usuario" }>,
  ctx: ContextoDaOrganizacao,
  dimensao: DimensaoDaRegra,
): RegraEfetiva {
  const { papel } = ator;
  if (papel === null) return { tipo: "nada" };
  if (papel === "manager" && ctx.unidadesLigado === true && dimensao === "conversa") {
    // Gerente com o interruptor de unidades ligado: só a conversa sem setor ou de departamento que ele alcança. A lista
    // ausente vale vazia (só o sem setor): nunca "tudo" por falta de dado.
    return { tipo: "filtrada", donoId: null, modo: "tudo", setores: ator.setoresDoGerente ?? [] };
  }
  if (papel === "manager" || papel === "admin") return { tipo: "tudo" };

  const restringePorSetor = dimensao === "conversa" && ctx.setorLigado;

  if (papel === "viewer") {
    // O viewer vem ANTES do dono no SQL e não tem o ramo do dono; com o setor ligado ele vê a conversa
    // sem setor e as dos seus setores (Q10 e decisão C).
    return restringePorSetor
      ? { tipo: "filtrada", donoId: null, modo: "tudo", setores: ator.setores }
      : { tipo: "tudo" };
  }

  const modo = ctx.modo === "all" ? "tudo" : ctx.modo === "own_and_unassigned" ? "sem_dono" : "nada";
  const setores = restringePorSetor ? ator.setores : null;
  if (modo === "tudo" && setores === null) return { tipo: "tudo" };
  return { tipo: "filtrada", donoId: ator.userId, modo, setores };
}

/** Decide sobre UMA linha já lida, a partir da regra normalizada: uma só lógica para as duas formas. */
function aplica(regra: RegraEfetiva, dono: string | null, setor: string | null): boolean {
  if (regra.tipo === "tudo") return true;
  if (regra.tipo === "nada") return false;
  if (regra.exigeSetor !== undefined && (setor === null || !regra.exigeSetor.includes(setor))) return false;
  // O dono vem ANTES do setor (Q5): quem é dono vê mesmo em setor alheio.
  if (regra.donoId !== null && dono === regra.donoId) return true;
  if (regra.setores !== null && setor !== null && !regra.setores.includes(setor)) return false;
  if (regra.modo === "tudo") return true;
  if (regra.modo === "sem_dono") return dono === null;
  return false;
}

export function podeVerConversa(ator: AtorDeVisibilidade, ctx: ContextoDaOrganizacao, c: ConversaParaDecidir): boolean {
  return aplica(regraEfetiva(ator, ctx, "conversa"), c.assignedToUserId, c.departmentId);
}

/**
 * Espelho de `fn_can_view_lead`: papel, dono do lead e `visibility_mode`, SEM setor. A composição
 * "lead E conversa" da atividade conversacional (F6-2) é da T3.5/T4b, depois da T3.3.
 */
export function podeVerLead(ator: AtorDeVisibilidade, ctx: ContextoDaOrganizacao, l: LeadParaDecidir): boolean {
  // Spec 263: com o interruptor de unidades ligado, o card só é visível se o FUNIL for (e depois vale a regra de hoje).
  if (!funilPermite(ator, ctx, l.pipelineId ?? null)) return false;
  return aplica(regraEfetiva(ator, ctx, "lead"), l.ownerUserId, null);
}

/**
 * Espelho de `fn_can_view_pipeline` (spec 263). `ator.funis` já chega resolvido por `carregar.ts` (a regra de gerente por
 * unidade e a de acesso por pessoa moram no carregamento), então aqui a decisão é só de pertencimento. Desligado, `true`.
 * `admin` e `sistema` não dependem de lista. `token` não tem pessoa nem unidade: segue a regra de hoje.
 */
export function podeVerFunil(ator: AtorDeVisibilidade, ctx: ContextoDaOrganizacao, pipelineId: string | null): boolean {
  return funilPermite(ator, ctx, pipelineId);
}

function funilPermite(ator: AtorDeVisibilidade, ctx: ContextoDaOrganizacao, pipelineId: string | null): boolean {
  exigeMotivo(ator);
  if (ctx.unidadesLigado !== true) {
    // 0286: o funil segue o departamento quando o isolamento está ligado (espelho de private_acesso.fn_funil_no_setor).
    if (!ctx.setorLigado || ator.tipo !== "usuario") return true;
    if (ator.papel === null) return false;
    if (ator.papel === "admin" || ator.papel === "manager") return true;
    if (pipelineId === null) return true;
    return (ator.funisDoSetor ?? []).includes(pipelineId);
  }
  if (ator.tipo !== "usuario") return true;
  if (ator.papel === null) return false;
  if (ator.papel === "admin") return true;
  if (pipelineId === null) return false;
  return (ator.funis ?? []).includes(pipelineId);
}
