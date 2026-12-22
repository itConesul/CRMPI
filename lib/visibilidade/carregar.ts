/**
 * LEITURA do que a regra de visibilidade (`regra.ts`) precisa: o contexto da organização e o ator.
 *
 * **Falha FECHADA.** Ao contrário de `lib/expediente/carregar.ts` (que falha aberta de propósito: um erro
 * de banco não pode virar "ninguém atende"), aqui um erro de banco não pode virar "todos veem tudo".
 * Qualquer leitura que falhe LANÇA, e a rota responde erro. Um `catch` que devolva ator `sistema` por
 * conveniência é exatamente o defeito que a varredura (`tests/unit/visibilidade-varredura.test.ts`) existe
 * para pegar (spec T3.4, §2.6).
 *
 * O `db` chega por PARÂMETRO e este módulo NÃO importa client admin (RNF-2): quem chama decide com que
 * credencial ler, e a varredura confere o chamador. As três tabelas lidas (`organizations`,
 * `user_organizations`, `department_members`) carregam `organization_id` em toda consulta, resolvido de
 * fonte confiável pelo chamador (`requireRole`), nunca do body.
 *
 * `carregarAtores` existe para o push (N destinatários por evento): UMA consulta por tabela, nunca uma por
 * destinatário (RNF-1).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Role } from "@/lib/auth/types";

import type { AtorDeVisibilidade, ContextoDaOrganizacao, ModoDeVisibilidade } from "./regra";

/** Tipo do client aceito: o do supabase-js, qualquer credencial. */
export type SupabaseClientLike = SupabaseClient;

const MODO_PADRAO: ModoDeVisibilidade = "own_and_unassigned";

/**
 * Espelha o `case` do SQL: `all` e `own_and_unassigned` são os dois valores com ramo próprio; QUALQUER
 * outro valor cai no `else false`, que é o ramo de `own`. Valor desconhecido NEGA, nunca libera.
 */
function lerModo(bruto: unknown): ModoDeVisibilidade {
  if (bruto === undefined || bruto === null) return MODO_PADRAO;
  if (bruto === "all") return "all";
  if (bruto === "own_and_unassigned") return "own_and_unassigned";
  return "own";
}

/** Só o booleano `true` liga o setor: 'true', 1 e objetos não ligam (Q-3 da T3.4: ausente = desligado). */
export function lerSetorLigado(settings: Record<string, unknown> | null): boolean {
  const iso = settings?.department_isolation;
  if (iso === null || typeof iso !== "object") return false;
  return (iso as { enabled?: unknown }).enabled === true;
}

/** Só o booleano `true` liga o acesso por unidade (spec 263): 'true', 1 e objetos não ligam. Ausente = desligado. */
export function lerUnidadesLigado(settings: Record<string, unknown> | null): boolean {
  const u = settings?.unit_access;
  if (u === null || typeof u !== "object") return false;
  return (u as { enabled?: unknown }).enabled === true;
}

export async function carregarContexto(db: SupabaseClientLike, organizationId: string): Promise<ContextoDaOrganizacao> {
  const { data, error } = await db.from("organizations").select("settings").eq("id", organizationId).maybeSingle();
  if (error) throw new Error(`visibilidade: leitura do contexto da organização falhou: ${error.message}`);
  // Linha ausente SEM erro é o que a RLS devolve quando esconde a linha, ou um id errado. Não é um estado
  // normal e não vira default: um default aqui seria "sem restrição".
  if (data === null) throw new Error("visibilidade: organização não encontrada ao carregar o contexto");
  const settings = (data as { settings?: Record<string, unknown> | null }).settings ?? null;
  // A chave só existe quando LIGADO: o contexto de quem não ligou é idêntico ao de antes desta spec.
  return {
    modo: lerModo(settings?.visibility_mode),
    setorLigado: lerSetorLigado(settings),
    ...(lerUnidadesLigado(settings) ? { unidadesLigado: true } : {}),
  };
}

/**
 * O interruptor de unidades. Quem já carregou o contexto o PASSA (`contexto`); sem ele vale "desligado" e não há consulta
 * extra — é o que mantém o comportamento (e as consultas) de quem não ligou idênticos aos de antes da spec 263.
 * O risco do chamador esquecido é fechado por `tests/unit/carregar-ator-recebe-contexto.test.ts`, que reprova toda chamada
 * de `carregarAtor`/`carregarAtores` sem o contexto.
 */
async function unidadesLigadoDe(_db: SupabaseClientLike, _organizationId: string, contexto?: ContextoDaOrganizacao): Promise<boolean> {
  return contexto?.unidadesLigado === true;
}

interface Alcance {
  setoresDoGerente?: readonly string[];
  funis?: readonly string[];
  setoresComUnidade?: readonly string[];
}

/**
 * O alcance por unidade/funil de cada pessoa (spec 263), em LOTE e só com o interruptor ligado. Espelha as funções SQL:
 *  - gerente: departamentos sem unidade + os de unidade dele; funis = os sem departamento + os desses departamentos;
 *  - atendente e viewer: funis de `user_pipeline_access`;
 *  - admin e papel nulo: nada a carregar (admin não depende de lista; papel nulo nega por si).
 * FALHA FECHADA: erro de leitura lança.
 */
async function carregarAlcances(
  db: SupabaseClientLike,
  organizationId: string,
  quem: ReadonlyArray<{ userId: string; papel: Role | null }>,
): Promise<Map<string, Alcance>> {
  const resultado = new Map<string, Alcance>();
  const gerentes = quem.filter((q) => q.papel === "manager").map((q) => q.userId);
  const operadores = quem.filter((q) => q.papel === "agent" || q.papel === "viewer").map((q) => q.userId);

  // D-4 (0285): os departamentos COM unidade valem para todo não-admin (a conversa fora deles é só do admin).
  const naoAdmins = quem.filter((q) => q.papel !== null && q.papel !== "admin").map((q) => q.userId);
  let setoresComUnidade: string[] = [];
  if (naoAdmins.length > 0) {
    const r = await db.from("departments").select("id, unit_id").eq("organization_id", organizationId);
    if (r.error) throw new Error(`visibilidade: leitura das unidades dos departamentos falhou: ${r.error.message}`);
    setoresComUnidade = ((r.data ?? []) as Array<{ id: string; unit_id: string | null }>).filter((d) => d.unit_id !== null).map((d) => d.id);
  }

  const lidas = await Promise.all([
    gerentes.length === 0
      ? Promise.resolve(null)
      : Promise.all([
          db.from("manager_units").select("user_id, unit_id").eq("organization_id", organizationId).in("user_id", gerentes),
          db.from("departments").select("id, unit_id").eq("organization_id", organizationId),
          db.from("crm_pipelines").select("id, department_id").eq("organization_id", organizationId),
        ]),
    operadores.length === 0
      ? Promise.resolve(null)
      : db.from("user_pipeline_access").select("user_id, pipeline_id").eq("organization_id", organizationId).in("user_id", operadores),
  ]);

  const [doGerente, doOperador] = lidas;
  if (doGerente) {
    const [mu, deps, pipes] = doGerente;
    for (const r of [mu, deps, pipes]) {
      if (r.error) throw new Error(`visibilidade: leitura do alcance por unidade falhou: ${r.error.message}`);
    }
    const unidadesDe = new Map<string, Set<string>>();
    for (const m of (mu.data ?? []) as Array<{ user_id: string; unit_id: string }>) {
      const set = unidadesDe.get(m.user_id) ?? new Set<string>();
      set.add(m.unit_id);
      unidadesDe.set(m.user_id, set);
    }
    const departamentos = (deps.data ?? []) as Array<{ id: string; unit_id: string | null }>;
    const funisDaOrg = (pipes.data ?? []) as Array<{ id: string; department_id: string | null }>;
    for (const g of gerentes) {
      const minhas = unidadesDe.get(g) ?? new Set<string>();
      const setores = departamentos.filter((d) => d.unit_id === null || minhas.has(d.unit_id)).map((d) => d.id);
      const permitidos = new Set(setores);
      const funis = funisDaOrg.filter((p) => p.department_id === null || permitidos.has(p.department_id)).map((p) => p.id);
      resultado.set(g, { setoresDoGerente: setores, funis, setoresComUnidade });
    }
  }
  if (doOperador) {
    if (doOperador.error) throw new Error(`visibilidade: leitura do acesso por funil falhou: ${doOperador.error.message}`);
    const porPessoa = new Map<string, string[]>();
    for (const a of (doOperador.data ?? []) as Array<{ user_id: string; pipeline_id: string }>) {
      const lista = porPessoa.get(a.user_id) ?? [];
      lista.push(a.pipeline_id);
      porPessoa.set(a.user_id, lista);
    }
    for (const o of operadores) resultado.set(o, { funis: porPessoa.get(o) ?? [], setoresComUnidade });
  }
  return resultado;
}

/**
 * 0286: com o isolamento ligado e o acesso por unidade desligado, os funis de cada atendente/leitor = os sem departamento + os dos
 * departamentos de que é membro. Uma leitura de `crm_pipelines` por lote. FALHA FECHADA: erro de leitura lança.
 */
async function carregarFunisDoSetor(
  db: SupabaseClientLike,
  organizationId: string,
  setoresDe: ReadonlyMap<string, readonly string[]>,
): Promise<Map<string, string[]>> {
  const r = await db.from("crm_pipelines").select("id, department_id").eq("organization_id", organizationId);
  if (r.error) throw new Error(`visibilidade: leitura dos funis por departamento falhou: ${r.error.message}`);
  const funis = (r.data ?? []) as Array<{ id: string; department_id: string | null }>;
  const resultado = new Map<string, string[]>();
  for (const [userId, setores] of setoresDe) {
    const meus = new Set(setores);
    resultado.set(userId, funis.filter((f) => f.department_id === null || meus.has(f.department_id)).map((f) => f.id));
  }
  return resultado;
}

const funilPorSetorValeDe = (contexto?: ContextoDaOrganizacao): boolean =>
  contexto?.setorLigado === true && contexto.unidadesLigado !== true;

export async function carregarAtor(
  db: SupabaseClientLike,
  i: { organizationId: string; userId: string; papel: Role; contexto?: ContextoDaOrganizacao },
): Promise<AtorDeVisibilidade> {
  // `papel` vem de `requireRole` (já efetivo). Tipado como obrigatório; em tempo de execução recusa o ausente
  // em vez de tratá-lo como "sem restrição".
  if (!i.papel) throw new Error("visibilidade: papel ausente ao carregar o ator");
  const { data, error } = await db
    .from("department_members")
    .select("department_id")
    .eq("organization_id", i.organizationId)
    .eq("user_id", i.userId);
  if (error) throw new Error(`visibilidade: leitura dos setores do ator falhou: ${error.message}`);
  const setores = ((data ?? []) as Array<{ department_id: string }>).map((l) => l.department_id);
  const base = { tipo: "usuario" as const, userId: i.userId, organizationId: i.organizationId, papel: i.papel, setores };
  if (funilPorSetorValeDe(i.contexto) && (i.papel === "agent" || i.papel === "viewer")) {
    const funisDoSetor = (await carregarFunisDoSetor(db, i.organizationId, new Map([[i.userId, setores]]))).get(i.userId) ?? [];
    return { ...base, funisDoSetor };
  }
  if (!(await unidadesLigadoDe(db, i.organizationId, i.contexto))) return base;
  const alcance = (await carregarAlcances(db, i.organizationId, [{ userId: i.userId, papel: i.papel }])).get(i.userId) ?? {};
  return { ...base, ...alcance };
}

/**
 * O ator de cada `userId`, em LOTE. O papel vem de `user_organizations` (só membros ATIVOS:
 * `revoked_at is null`, o mesmo filtro de `fn_user_role_in_org`); quem não tem vínculo ativo entra com
 * `papel: null`, e portanto NÃO vê nada. A entrada nunca some em silêncio: toda id pedida está no mapa.
 */
export async function carregarAtores(
  db: SupabaseClientLike,
  organizationId: string,
  userIds: readonly string[],
  contexto?: ContextoDaOrganizacao,
): Promise<Map<string, AtorDeVisibilidade>> {
  const ids = [...new Set(userIds)];
  const mapa = new Map<string, AtorDeVisibilidade>();
  if (ids.length === 0) return mapa;

  const [membros, vinculos] = await Promise.all([
    db
      .from("user_organizations")
      .select("user_id, role")
      .eq("organization_id", organizationId)
      .in("user_id", ids)
      .is("revoked_at", null),
    db
      .from("department_members")
      .select("user_id, department_id")
      .eq("organization_id", organizationId)
      .in("user_id", ids),
  ]);
  if (membros.error) throw new Error(`visibilidade: leitura dos papéis falhou: ${membros.error.message}`);
  if (vinculos.error) throw new Error(`visibilidade: leitura dos setores falhou: ${vinculos.error.message}`);

  const papelDe = new Map<string, Role>();
  for (const m of (membros.data ?? []) as Array<{ user_id: string; role: Role }>) papelDe.set(m.user_id, m.role);
  const setoresDe = new Map<string, string[]>();
  for (const v of (vinculos.data ?? []) as Array<{ user_id: string; department_id: string }>) {
    const lista = setoresDe.get(v.user_id) ?? [];
    lista.push(v.department_id);
    setoresDe.set(v.user_id, lista);
  }

  const ligado = await unidadesLigadoDe(db, organizationId, contexto);
  const alcances = ligado
    ? await carregarAlcances(db, organizationId, ids.map((userId) => ({ userId, papel: papelDe.get(userId) ?? null })))
    : new Map<string, Alcance>();
  const funisPorSetor = funilPorSetorValeDe(contexto)
    ? await carregarFunisDoSetor(
        db,
        organizationId,
        new Map(ids.filter((u) => ["agent", "viewer"].includes(papelDe.get(u) ?? "")).map((u) => [u, setoresDe.get(u) ?? []])),
      )
    : new Map<string, string[]>();

  for (const userId of ids) {
    mapa.set(userId, {
      tipo: "usuario",
      userId,
      organizationId,
      papel: papelDe.get(userId) ?? null,
      setores: setoresDe.get(userId) ?? [],
      ...(alcances.get(userId) ?? {}),
      ...(funisPorSetor.has(userId) ? { funisDoSetor: funisPorSetor.get(userId) } : {}),
    });
  }
  return mapa;
}
