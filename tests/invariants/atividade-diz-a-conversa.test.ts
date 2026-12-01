import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * A ATIVIDADE PASSA A DIZER DE QUAL CONVERSA VEIO (T3.3 da #67, migration 0245;
 * spec `docs/specs/sdd/67-t3-3-atividade-diz-a-conversa/`, aprovada pelo Sciuba em `5942a2e`).
 *
 * `crm_lead_activities` guarda, em oito tipos, conteúdo DE CONVERSA, mas não dizia de qual. Esta tarefa só GRAVA: a coluna
 * `conversation_id` (FK composta com `organization_id`), o backfill do histórico e, na PR seguinte, os seis emissores. A regra
 * que LÊ a coluna é da T4b. O que está sob prova aqui, e por quê:
 *
 *  1. **CA-1 — o backfill casa o que tem origem e deixa `null` o que não tem.** Nunca um palpite. As nove situações da spec,
 *     mais um tipo por origem. A origem "errada" (conversa inexistente, de OUTRA organização, `payload` que não é uuid) não
 *     derruba a migration nem grava nada.
 *  2. **CA-2 — idempotente.** Re-aplicar o apêndice, com o banco já povoado, não muda linha preenchida e não duplica índice nem
 *     constraint. É o que o `update.sh` do clone faz.
 *  3. **CA-5 — a organização é garantida pela FK composta, sem gatilho.** Conversa de outra organização é recusada (`23503`).
 *     E o caso que o revisor mediu no #158: o `agent` que acabou de TRANSFERIR a conversa (e por isso já não a vê) grava a
 *     atividade da própria transferência, com sessão REAL. A versão com gatilho perdia essa linha; a FK não passa pela RLS de
 *     ninguém. É teste de REGRESSÃO: passa por construção com a FK e tem de continuar passando.
 *  4. **CA-6 — apagar a conversa não apaga a atividade.** `on delete set null (conversation_id)`: a coluna vira `null` e a
 *     organização fica intacta (sem a lista de colunas o `set null` atingiria `organization_id`, que é `not null`).
 *
 * Como o backfill é testado: o teste lê do `baseline.sql` o BLOCO da migration 0245 e o EXECUTA de novo, depois de semear
 * atividades com `conversation_id` nulo. Isso é exatamente o `update.sh` num banco povoado, e prova o texto que o self-host
 * realmente aplica (o arquivo de `migrations/` não é o que o kit usa).
 *
 * Fora desta PR (vêm na PR do código): CA-3 (emissores), CA-4 (compilador), CA-7 (lista do SQL = `ATIVIDADES_DE_CONVERSA`) e
 * CA-9 (as duas populações de `followup_scheduled`). Arquivo NOVO de propósito: `tests/invariants/**` é congelado.
 */

const MARCADOR = "-- ---- crm_lead_activities.conversation_id (migration 0245) ----";
const BASELINE = join(process.cwd(), "supabase", "baseline.sql");

/** O bloco da migration no baseline: do marcador até o próximo bloco (ou o fim do arquivo). */
function blocoDaMigration(): string {
  const texto = readFileSync(BASELINE, "utf8");
  const ini = texto.indexOf(MARCADOR);
  if (ini < 0) {
    throw new Error(
      `o apêndice da migration 0245 não está no baseline.sql (marcador "${MARCADOR}" ausente): a coluna ` +
        "crm_lead_activities.conversation_id ainda não existe para o self-host",
    );
  }
  const prox = texto.indexOf("\n-- ---- ", ini + MARCADOR.length);
  return texto.slice(ini, prox < 0 ? undefined : prox);
}

const u = (n: number): string => `3a330000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const ORG_A = u(1);
const ORG_B = u(2);
const AGENTE = u(10); // o `agent` que NÃO vê a conversa transferida
const OUTRO = u(11); // para quem a conversa foi transferida
const CANAL_A = u(20);
const CANAL_B = u(21);
const PIPELINE = u(30);
const ESTAGIO = u(31);
const LEAD = u(32);

/** Cada conversa tem o PRÓPRIO contato: há `unique (contato, canal)`. */
const CONV = {
  C1: u(100), // origem 1: payload
  C2: u(101), // origem 2: source_id de módulo
  CJOB: u(102), // origem 3: job_queue do ai_turn
  CTRANSF: u(103), // transferida a OUTRO: o AGENTE não a vê
  CDEL: u(104), // a que se apaga no CA-6
  CB: u(105), // de OUTRA organização
} as const;
const contatoDe = (c: keyof typeof CONV): string => u(200 + Object.keys(CONV).indexOf(c));
const JOB_VIVO = u(300);
const JOB_EXPURGADO = u(301); // não existe em job_queue

const INEXISTENTE = u(999);

interface Situacao {
  nome: string;
  type: string;
  sourceModule: string;
  sourceId: string | null;
  payload: Record<string, unknown>;
  /** A conversa que o backfill tem de gravar, ou `null` (nunca um palpite). */
  esperado: string | null;
}

/**
 * As situações. Os OITO tipos aparecem: os sete e `followup_scheduled`, cujo histórico o backfill NÃO alcança (nem o da IA,
 * `source_id` nulo, nem o do CRM, `source_id` = id do lead): a T4b os separa por `source_id`, e é por isso que esta linha existe.
 */
const SITUACOES: Situacao[] = [
  { nome: "(1) payload.conversation_id válido", type: "handoff_triggered", sourceModule: "agent", sourceId: null, payload: { conversation_id: CONV.C1 }, esperado: CONV.C1 },
  { nome: "(2) source_id de módulo que aponta a conversa: inbox.comando / conversation_claimed", type: "conversation_claimed", sourceModule: "inbox.comando", sourceId: CONV.C2, payload: {}, esperado: CONV.C2 },
  { nome: "(2b) inbox.comando / conversation_transferred", type: "conversation_transferred", sourceModule: "inbox.comando", sourceId: CONV.C2, payload: {}, esperado: CONV.C2 },
  { nome: "(2c) inbox.comando / conversation_released", type: "conversation_released", sourceModule: "inbox.comando", sourceId: CONV.C2, payload: {}, esperado: CONV.C2 },
  { nome: "(2d) inbox.comando / conversation_ai_paused", type: "conversation_ai_paused", sourceModule: "inbox.comando", sourceId: CONV.C2, payload: {}, esperado: CONV.C2 },
  { nome: "(2e) human-handoff / handoff_triggered", type: "handoff_triggered", sourceModule: "human-handoff", sourceId: CONV.C1, payload: {}, esperado: CONV.C1 },
  { nome: "(2f) escalacao.retomada / handoff_resolved", type: "handoff_resolved", sourceModule: "escalacao.retomada", sourceId: CONV.C2, payload: {}, esperado: CONV.C2 },
  { nome: "(3) ai_turn com job_queue VIVO", type: "ai_turn", sourceModule: "ai", sourceId: JOB_VIVO, payload: {}, esperado: CONV.CJOB },
  { nome: "(4) ai_turn com job EXPURGADO fica null", type: "ai_turn", sourceModule: "ai", sourceId: JOB_EXPURGADO, payload: {}, esperado: null },
  { nome: "(5) sem origem nenhuma fica null", type: "handoff_resolved", sourceModule: "crm", sourceId: null, payload: {}, esperado: null },
  { nome: "(6) payload.conversation_id que NÃO é uuid: não derruba e fica null", type: "handoff_triggered", sourceModule: "agent", sourceId: null, payload: { conversation_id: "isto-nao-e-uuid" }, esperado: null },
  { nome: "(7) conversa INEXISTENTE fica null", type: "handoff_triggered", sourceModule: "agent", sourceId: null, payload: { conversation_id: INEXISTENTE }, esperado: null },
  { nome: "(8) conversa de OUTRA organização fica null (nunca é gravada)", type: "handoff_triggered", sourceModule: "agent", sourceId: null, payload: { conversation_id: CONV.CB }, esperado: null },
  { nome: "(8b) source_id de módulo que aponta conversa de OUTRA organização fica null", type: "conversation_claimed", sourceModule: "inbox.comando", sourceId: CONV.CB, payload: {}, esperado: null },
  { nome: "(9) tipo NÃO conversacional com payload.conversation_id NÃO é tocado", type: "note", sourceModule: "crm", sourceId: null, payload: { conversation_id: CONV.C1 }, esperado: null },
  { nome: "(9b) tipo não conversacional com source_id de módulo conversacional NÃO é tocado", type: "stage_changed", sourceModule: "inbox.comando", sourceId: CONV.C2, payload: {}, esperado: null },
  { nome: "(10) followup_scheduled, caminho da IA (source_id nulo): histórico fica null", type: "followup_scheduled", sourceModule: "agent", sourceId: null, payload: { retorno_id: INEXISTENTE }, esperado: null },
  { nome: "(10b) followup_scheduled, caminho do CRM (source_id = id do lead): fica null", type: "followup_scheduled", sourceModule: "crm", sourceId: LEAD, payload: { retorno_id: INEXISTENTE }, esperado: null },
];

const idDaSituacao = (i: number): string => u(1000 + i);
/** Linha que JÁ vem preenchida com uma conversa diferente da que o payload diz: o backfill não a reescreve (CA-2). */
const ID_JA_PREENCHIDA = u(2000);

function semear(): void {
  sql(`
    insert into auth.users (id, email) values
      ('${AGENTE}', 'adc-agente@invariant.test'), ('${OUTRO}', 'adc-outro@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG_A}', 'adc-a', 'ADC A', 'ADC A', '{"visibility_mode":"own_and_unassigned"}'::jsonb),
      ('${ORG_B}', 'adc-b', 'ADC B', 'ADC B', '{}'::jsonb) on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${AGENTE}', '${ORG_A}', 'agent', now()), ('${OUTRO}', '${ORG_A}', 'agent', now()) on conflict do nothing;
    do $adc$ begin
      insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values
        ('${CANAL_A}', '${ORG_A}', 'adc-a', '\\x00'::bytea), ('${CANAL_B}', '${ORG_B}', 'adc-b', '\\x00'::bytea);
    exception when unique_violation then null; end $adc$;
    ${(Object.keys(CONV) as Array<keyof typeof CONV>)
      .map((c) => {
        const org = c === "CB" ? ORG_B : ORG_A;
        const canal = c === "CB" ? CANAL_B : CANAL_A;
        const dono = c === "CTRANSF" ? `'${OUTRO}'` : "null";
        return `insert into public.contacts (id, organization_id, display_name) values ('${contatoDe(c)}', '${org}', 'ADC ${c}') on conflict do nothing;
        insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, assigned_to_user_id)
          values ('${CONV[c]}', '${org}', '${contatoDe(c)}', '${canal}', 'open', ${dono}) on conflict do nothing;`;
      })
      .join("\n")}
    insert into public.crm_pipelines (id, organization_id, name, slug) values ('${PIPELINE}', '${ORG_A}', 'ADC', 'adc') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values ('${ESTAGIO}', '${ORG_A}', '${PIPELINE}', 'Novo', 'novo', 1) on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, owner_user_id) values ('${LEAD}', '${ORG_A}', '${PIPELINE}', '${ESTAGIO}', 'Lead ADC', '${AGENTE}') on conflict do nothing;
    -- O job vivo do ai_turn: a ÚNICA pista da conversa dele.
    insert into public.job_queue (id, organization_id, contact_id, kind, payload)
      values ('${JOB_VIVO}', '${ORG_A}', '${contatoDe("CJOB")}', 'inbound_turn', '{"conversation_id":"${CONV.CJOB}"}'::jsonb) on conflict do nothing;
  `);

  // As atividades entram SEM mencionar a coluna nova: é o histórico que o backfill encontra.
  const linhas = SITUACOES.map(
    (s, i) => `('${idDaSituacao(i)}', '${ORG_A}', '${LEAD}', '${s.sourceModule}', ${s.sourceId ? `'${s.sourceId}'` : "null"}, '${s.type}', '${JSON.stringify(s.payload)}'::jsonb)`,
  );
  sql(`insert into public.crm_lead_activities (id, organization_id, lead_id, source_module, source_id, type, payload) values ${linhas.join(",\n")};`);
}

/** O backfill roda UMA vez sobre o histórico semeado; todo teste que lê o resultado passa por aqui. */
let rodouBackfill = false;
function backfill(): void {
  if (rodouBackfill) return;
  sql(blocoDaMigration());
  rodouBackfill = true;
}

const conversaDe = (id: string): string | null => {
  const v = sql(`select coalesce(conversation_id::text, '(null)') from public.crm_lead_activities where id = '${id}'`);
  return v === "(null)" ? null : v;
};

beforeAll(() => {
  semear();
});

describe("CA-1 · o backfill casa o que tem origem e deixa null o que não tem", () => {
  it("o conjunto semeado tem os OITO tipos conversacionais (senão o teste não cobre o que diz)", () => {
    const tipos = new Set(SITUACOES.map((s) => s.type));
    for (const t of ["ai_turn", "handoff_triggered", "handoff_resolved", "conversation_claimed", "conversation_transferred", "conversation_released", "conversation_ai_paused", "followup_scheduled"]) {
      expect(tipos.has(t), `falta o tipo ${t} no conjunto semeado`).toBe(true);
    }
  });

  SITUACOES.forEach((s, i) => {
    it(s.nome, () => {
      backfill();
      expect(conversaDe(idDaSituacao(i))).toBe(s.esperado);
    });
  });
});

describe("CA-2 · idempotente: re-aplicar não muda linha preenchida nem duplica índice e constraint", () => {
  const snapshot = (): string =>
    sql(`select string_agg(id::text || '=' || coalesce(conversation_id::text, '-'), ',' order by id) from public.crm_lead_activities where organization_id = '${ORG_A}'`);
  const objetos = (): string =>
    sql(`select
      (select count(*) from pg_constraint where conname = 'crm_lead_activities_conversation_fkey') || '|' ||
      (select count(*) from pg_indexes where schemaname = 'public' and indexname = 'idx_lead_activities_conversation') || '|' ||
      (select count(*) from pg_indexes where schemaname = 'public' and indexname = 'conversations_id_organization_id_key') || '|' ||
      (select count(*) from information_schema.columns where table_name = 'crm_lead_activities' and column_name = 'conversation_id')`);

  it("a 2ª e a 3ª aplicação do bloco não mudam nenhuma linha e deixam UM de cada objeto", () => {
    backfill();
    const antes = snapshot();
    const objetosAntes = objetos();
    sql(blocoDaMigration());
    sql(blocoDaMigration());
    expect(snapshot()).toBe(antes);
    expect(objetos()).toBe(objetosAntes);
    expect(objetos()).toBe("1|1|1|1");
  });

  it("linha que JÁ vem preenchida NÃO é reescrita, ainda que o payload aponte outra conversa", () => {
    backfill();
    sql(`insert into public.crm_lead_activities (id, organization_id, lead_id, source_module, type, payload, conversation_id)
         values ('${ID_JA_PREENCHIDA}', '${ORG_A}', '${LEAD}', 'agent', 'handoff_triggered', '{"conversation_id":"${CONV.C1}"}'::jsonb, '${CONV.C2}')`);
    sql(blocoDaMigration());
    expect(conversaDe(ID_JA_PREENCHIDA)).toBe(CONV.C2);
  });

  it("o apêndice não cria função, gatilho, policy nem grant (RNF-1): o bloco não os menciona", () => {
    const bloco = blocoDaMigration().replace(/--.*$/gm, ""); // sem comentário
    expect(bloco).not.toMatch(/create\s+(or\s+replace\s+)?function/i);
    expect(bloco).not.toMatch(/create\s+(or\s+replace\s+)?trigger/i);
    expect(bloco).not.toMatch(/create\s+policy|drop\s+policy|alter\s+policy/i);
    expect(bloco).not.toMatch(/\bgrant\b|\brevoke\b/i);
    expect(bloco).not.toMatch(/security\s+definer/i);
    expect(bloco).not.toMatch(/\bcheck\s*\(/i); // coluna de vocabulário ABERTO: nenhum CHECK (RF-6)
  });
});

describe("CA-5 · a organização é garantida pela FK composta, e o agent que não vê a conversa grava", () => {
  /** Insere como superusuário e devolve o erro (se houve). A FK vale para todo papel. */
  const tentar = (dml: string): string | null => {
    try {
      sql(dml);
      return null;
    } catch (err) {
      return String((err as { stderr?: Buffer | string }).stderr ?? err);
    }
  };
  const nova = (conv: string | null, org = ORG_A): string => `insert into public.crm_lead_activities (organization_id, lead_id, source_module, type, conversation_id)
    values ('${org}', '${LEAD}', 'agent', 'handoff_triggered', ${conv ? `'${conv}'` : "null"})`;

  it("conversa de OUTRA organização é recusada pela FK composta (23503), no insert", () => {
    backfill();
    expect(tentar(nova(CONV.CB))).toMatch(/violates foreign key constraint/i);
  });
  it("conversa da MESMA organização passa; null passa", () => {
    backfill();
    expect(tentar(nova(CONV.C1))).toBeNull();
    expect(tentar(nova(null))).toBeNull();
  });
  it("o mesmo num UPDATE da coluna: outra organização é recusada, a mesma passa", () => {
    backfill();
    const id = u(3000);
    sql(`insert into public.crm_lead_activities (id, organization_id, lead_id, source_module, type) values ('${id}', '${ORG_A}', '${LEAD}', 'agent', 'handoff_triggered')`);
    expect(tentar(`update public.crm_lead_activities set conversation_id = '${CONV.CB}' where id = '${id}'`)).toMatch(/violates foreign key constraint/i);
    expect(tentar(`update public.crm_lead_activities set conversation_id = '${CONV.C1}' where id = '${id}'`)).toBeNull();
  });

  /**
   * O DEFEITO QUE O REVISOR MEDIU NO #158 (versão com gatilho): um `agent` em `own`/`own_and_unassigned` que acabou de
   * transferir a conversa já não a vê, e o gatilho (que consultava `conversations` sob a RLS dele) recusava a linha da
   * transferência. A FK não passa pela RLS: o insert tem de passar. SESSÃO REAL (`authenticated` + claims), não cliente falso.
   */
  for (const modo of ["own_and_unassigned", "own"] as const) {
    it(`regressão (modo ${modo}): o agent que NÃO vê a conversa grava a atividade da própria transferência`, () => {
      backfill();
      sql(`update public.organizations set settings = '{"visibility_mode":"${modo}"}'::jsonb where id = '${ORG_A}'`);
      // CONTROLE: o agent realmente não vê a conversa (sem isto o teste seria vazio).
      const visto = sql(`
        set role authenticated;
        select set_config('request.jwt.claims', '{"sub":"${AGENTE}"}', false);
        select count(*) from public.conversations where id = '${CONV.CTRANSF}';`);
      expect(visto.split("\n").pop(), "o agent não pode ver a conversa transferida: o caso de regressão seria vazio").toBe("0");

      const id = u(3100 + (modo === "own" ? 1 : 0));
      sql(`
        set role authenticated;
        select set_config('request.jwt.claims', '{"sub":"${AGENTE}"}', false);
        insert into public.crm_lead_activities (id, organization_id, lead_id, source_module, source_id, type, conversation_id)
          values ('${id}', '${ORG_A}', '${LEAD}', 'inbox.comando', '${CONV.CTRANSF}', 'conversation_transferred', '${CONV.CTRANSF}');`);
      expect(conversaDe(id), "a linha da transferência se perdeu").toBe(CONV.CTRANSF);
    });
  }
});

describe("CA-6 · apagar a conversa não apaga a atividade", () => {
  it("a FK é `on delete set null (conversation_id)`, com a lista de colunas", () => {
    backfill();
    const def = sql(`select pg_get_constraintdef(oid) from pg_constraint where conname = 'crm_lead_activities_conversation_fkey'`);
    expect(def).toMatch(/FOREIGN KEY \(conversation_id, organization_id\) REFERENCES conversations\(id, organization_id\)/i);
    expect(def).toMatch(/ON DELETE SET NULL \(conversation_id\)/i);
  });

  it("`delete from conversations` (service_role) deixa a linha com conversation_id nulo e a organização intacta", () => {
    backfill();
    const id = u(3200);
    sql(`insert into public.crm_lead_activities (id, organization_id, lead_id, source_module, type, conversation_id)
         values ('${id}', '${ORG_A}', '${LEAD}', 'agent', 'handoff_triggered', '${CONV.CDEL}')`);
    expect(conversaDe(id)).toBe(CONV.CDEL);
    sql(`set role service_role; delete from public.conversations where id = '${CONV.CDEL}';`);
    expect(sql(`select count(*) from public.crm_lead_activities where id = '${id}'`)).toBe("1");
    expect(conversaDe(id)).toBeNull();
    expect(sql(`select organization_id from public.crm_lead_activities where id = '${id}'`)).toBe(ORG_A);
  });
});
