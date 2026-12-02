import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * O AVISO DA CENTRAL PASSA A DIZER DE QUAL CONVERSA VEIO (T3.3b da #67, migration 0250;
 * spec `docs/specs/sdd/67-t3-3b-aviso-diz-a-conversa/`, aprovada pelo Sciuba em 2026-12-02).
 *
 * `agent_inbox_items` liga o aviso a uma conversa só por `ref_kind`/`ref_id`, texto livre e polimórfico. Esta tarefa só GRAVA:
 * a coluna `conversation_id` (FK composta com `organization_id`) e o backfill do histórico; os emissores vêm na PR do código. A
 * regra que LÊ a coluna é da T4b. O que está sob prova aqui:
 *
 *  1. **CA-1 — o backfill casa o que tem origem e deixa `null` o que não tem.** A ÚNICA origem é `ref_kind='conversation'`, e só
 *     se a conversa existe e é da MESMA organização. `ref_kind='contact'` (o `handoff`) NÃO se resolve pelo contato, porque o
 *     contato pode ter conversas em setores diferentes (Q-1 do dono), e `ref_kind='appointment'` NÃO se resolve pelo
 *     compromisso (Q-2). Controles negativos de cada um.
 *  2. **CA-2 — idempotente.** Re-aplicar o apêndice não muda linha preenchida nem duplica índice e constraint (o `update.sh`).
 *  3. **CA-5 — a organização é garantida pela FK composta, sem gatilho,** e o `agent` que não vê a conversa grava o aviso dela
 *     (sessão REAL), o defeito que a versão com gatilho teve na T3.3.
 *  4. **CA-6 — apagar a conversa não apaga o aviso:** `on delete set null (conversation_id)`.
 *  5. **CA-8 — nenhuma policy, função, gatilho, grant nem CHECK entra** (o bloco não os menciona).
 *
 * Como o backfill é testado: o teste lê do `baseline.sql` o BLOCO da migration e o EXECUTA de novo depois de semear avisos com
 * `conversation_id` nulo, que é o `update.sh` num banco povoado. Fora desta PR: CA-3, CA-4, CA-7 e CA-9 (emissores e o gate de
 * compilação, na PR do código). Arquivo NOVO de propósito: `tests/invariants/**` é congelado.
 *
 * Desvio da spec (CA-8): a spec dizia comparar `pg_policy`/`pg_proc` antes e depois do apêndice. Como o baseline que sobe o
 * banco de teste JÁ contém o apêndice, esse "antes/depois" seria uma comparação de um estado consigo mesmo; o que se mede é o
 * TEXTO do bloco, como na T3.3.
 */

const MARCADOR = "-- ---- agent_inbox_items.conversation_id (migration 0250) ----";
const BASELINE = join(process.cwd(), "supabase", "baseline.sql");

/** O bloco da migration no baseline: do marcador até o próximo bloco (ou o fim do arquivo). */
function blocoDaMigration(): string {
  const texto = readFileSync(BASELINE, "utf8");
  const ini = texto.indexOf(MARCADOR);
  if (ini < 0) {
    throw new Error(
      `o apêndice da migration 0250 não está no baseline.sql (marcador "${MARCADOR}" ausente): a coluna ` +
        "agent_inbox_items.conversation_id ainda não existe para o self-host",
    );
  }
  const prox = texto.indexOf("\n-- ---- ", ini + MARCADOR.length);
  return texto.slice(ini, prox < 0 ? undefined : prox);
}

const u = (n: number): string => `3a3b0000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const ORG_A = u(1);
const ORG_B = u(2);
const AGENTE = u(10); // o `agent` que NÃO vê a conversa transferida
const OUTRO = u(11); // para quem a conversa foi transferida
const CANAL_A = u(20);
const CANAL_B = u(21);

/** Cada conversa tem o PRÓPRIO contato: há `unique (contato, canal)`. */
const CONV = {
  C1: u(100), // a conversa que o aviso aponta
  CTRANSF: u(101), // transferida a OUTRO: o AGENTE não a vê
  CDEL: u(102), // a que se apaga no CA-6
  CB: u(103), // de OUTRA organização
} as const;
const contatoDe = (c: keyof typeof CONV): string => u(200 + Object.keys(CONV).indexOf(c));
const INEXISTENTE = u(999);
const UM_COMPROMISSO = u(998);

interface Situacao {
  nome: string;
  /** `null` = linha de plataforma (sem organização). */
  org: string | null;
  kind: string;
  refKind: string | null;
  refId: string | null;
  /** A conversa que o backfill tem de gravar, ou `null` (nunca um palpite). */
  esperado: string | null;
}

const SITUACOES: Situacao[] = [
  { nome: "(1) ref_kind=conversation, conversa da mesma organização: GRAVA", org: ORG_A, kind: "capabilities_missing", refKind: "conversation", refId: CONV.C1, esperado: CONV.C1 },
  { nome: "(2) ref_kind=conversation, conversa de OUTRA organização: fica null", org: ORG_A, kind: "capabilities_missing", refKind: "conversation", refId: CONV.CB, esperado: null },
  { nome: "(3) ref_kind=conversation, conversa INEXISTENTE: fica null", org: ORG_A, kind: "capabilities_missing", refKind: "conversation", refId: INEXISTENTE, esperado: null },
  { nome: "(4) ref_kind=conversation sem ref_id: fica null", org: ORG_A, kind: "message_send_stuck", refKind: "conversation", refId: null, esperado: null },
  { nome: "(5) CONTROLE: handoff com ref_kind=contact NÃO se resolve pelo contato (Q-1)", org: ORG_A, kind: "handoff", refKind: "contact", refId: contatoDe("C1"), esperado: null },
  { nome: "(6) CONTROLE: ref_kind=appointment NÃO se resolve pelo compromisso (Q-2)", org: ORG_A, kind: "appointment_outcome_required", refKind: "appointment", refId: UM_COMPROMISSO, esperado: null },
  { nome: "(7) aviso da organização (ai_budget) não é tocado", org: ORG_A, kind: "budget_exceeded", refKind: "ai_budget", refId: ORG_A, esperado: null },
  { nome: "(8) aviso de canal (channel_session) não é tocado", org: ORG_A, kind: "qr_rescan", refKind: "channel_session", refId: CANAL_A, esperado: null },
  { nome: "(9) sem ref_kind nenhum fica null", org: ORG_A, kind: "message_send_stuck", refKind: null, refId: null, esperado: null },
  { nome: "(10) aviso de PLATAFORMA (organization_id nulo) com ref conversation: fica null", org: null, kind: "other", refKind: "conversation", refId: CONV.C1, esperado: null },
];

const idDaSituacao = (i: number): string => u(1000 + i);
/** Linha que JÁ vem preenchida com uma conversa diferente da que o ref aponta: o backfill não a reescreve (CA-2). */
const ID_JA_PREENCHIDA = u(2000);

function semear(): void {
  sql(`
    insert into auth.users (id, email) values
      ('${AGENTE}', 'aviso-agente@invariant.test'), ('${OUTRO}', 'aviso-outro@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG_A}', 'aviso-a', 'AVISO A', 'AVISO A', '{"visibility_mode":"own_and_unassigned"}'::jsonb),
      ('${ORG_B}', 'aviso-b', 'AVISO B', 'AVISO B', '{}'::jsonb) on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${AGENTE}', '${ORG_A}', 'agent', now()), ('${OUTRO}', '${ORG_A}', 'agent', now()) on conflict do nothing;
    do $av$ begin
      insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values
        ('${CANAL_A}', '${ORG_A}', 'aviso-a', '\\x00'::bytea), ('${CANAL_B}', '${ORG_B}', 'aviso-b', '\\x00'::bytea);
    exception when unique_violation then null; end $av$;
    ${(Object.keys(CONV) as Array<keyof typeof CONV>)
      .map((c) => {
        const org = c === "CB" ? ORG_B : ORG_A;
        const canal = c === "CB" ? CANAL_B : CANAL_A;
        const dono = c === "CTRANSF" ? `'${OUTRO}'` : "null";
        return `insert into public.contacts (id, organization_id, display_name) values ('${contatoDe(c)}', '${org}', 'AVISO ${c}') on conflict do nothing;
        insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, assigned_to_user_id)
          values ('${CONV[c]}', '${org}', '${contatoDe(c)}', '${canal}', 'open', ${dono}) on conflict do nothing;`;
      })
      .join("\n")}
  `);

  // Os avisos entram SEM mencionar a coluna nova: é o histórico que o backfill encontra.
  const linhas = SITUACOES.map(
    (s, i) =>
      `('${idDaSituacao(i)}', ${s.org ? `'${s.org}'` : "null"}, '${s.kind}', 'critical', 'aviso ${i}', ${s.refKind ? `'${s.refKind}'` : "null"}, ${s.refId ? `'${s.refId}'` : "null"})`,
  );
  sql(`insert into public.agent_inbox_items (id, organization_id, kind, severity, title, ref_kind, ref_id) values ${linhas.join(",\n")};`);
}

/** O backfill roda UMA vez sobre o histórico semeado; todo teste que lê o resultado passa por aqui. */
let rodouBackfill = false;
function backfill(): void {
  if (rodouBackfill) return;
  sql(blocoDaMigration());
  rodouBackfill = true;
}

const conversaDe = (id: string): string | null => {
  const v = sql(`select coalesce(conversation_id::text, '(null)') from public.agent_inbox_items where id = '${id}'`);
  return v === "(null)" ? null : v;
};

beforeAll(() => {
  semear();
});

describe("CA-1 · o backfill casa o que tem origem e deixa null o que não tem", () => {
  SITUACOES.forEach((s, i) => {
    it(s.nome, () => {
      backfill();
      expect(conversaDe(idDaSituacao(i))).toBe(s.esperado);
    });
  });

  it("o conjunto semeado tem a situação que GRAVA e as que não podem gravar (senão o teste seria vazio)", () => {
    expect(SITUACOES.filter((s) => s.esperado !== null).length).toBeGreaterThanOrEqual(1);
    expect(SITUACOES.filter((s) => s.refKind === "contact" || s.refKind === "appointment").length).toBeGreaterThanOrEqual(2);
  });
});

describe("CA-2 · idempotente: re-aplicar não muda linha preenchida nem duplica índice e constraint", () => {
  const snapshot = (): string =>
    sql(`select string_agg(id::text || '=' || coalesce(conversation_id::text, '-'), ',' order by id) from public.agent_inbox_items where title like 'aviso %' or id = '${ID_JA_PREENCHIDA}'`);
  const objetos = (): string =>
    sql(`select
      (select count(*) from pg_constraint where conname = 'agent_inbox_items_conversation_fkey') || '|' ||
      (select count(*) from pg_indexes where schemaname = 'public' and indexname = 'idx_agent_inbox_items_conversation') || '|' ||
      (select count(*) from pg_indexes where schemaname = 'public' and indexname = 'conversations_id_organization_id_key') || '|' ||
      (select count(*) from information_schema.columns where table_name = 'agent_inbox_items' and column_name = 'conversation_id')`);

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

  it("linha que JÁ vem preenchida NÃO é reescrita, ainda que o ref_id aponte outra conversa", () => {
    backfill();
    sql(`insert into public.agent_inbox_items (id, organization_id, kind, severity, title, ref_kind, ref_id, conversation_id)
         values ('${ID_JA_PREENCHIDA}', '${ORG_A}', 'capabilities_missing', 'critical', 'ja preenchida', 'conversation', '${CONV.C1}', '${CONV.CTRANSF}')`);
    sql(blocoDaMigration());
    expect(conversaDe(ID_JA_PREENCHIDA)).toBe(CONV.CTRANSF);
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
  const novo = (conv: string | null, org = ORG_A): string => `insert into public.agent_inbox_items (organization_id, kind, severity, title, conversation_id)
    values ('${org}', 'capabilities_missing', 'critical', 'novo', ${conv ? `'${conv}'` : "null"})`;

  it("conversa de OUTRA organização é recusada pela FK composta (23503), no insert", () => {
    backfill();
    expect(tentar(novo(CONV.CB))).toMatch(/violates foreign key constraint/i);
  });
  it("conversa da MESMA organização passa; null passa", () => {
    backfill();
    expect(tentar(novo(CONV.C1))).toBeNull();
    expect(tentar(novo(null))).toBeNull();
  });
  it("o mesmo num UPDATE da coluna: outra organização é recusada, a mesma passa", () => {
    backfill();
    const id = u(3000);
    sql(`insert into public.agent_inbox_items (id, organization_id, kind, severity, title) values ('${id}', '${ORG_A}', 'capabilities_missing', 'critical', 'upd')`);
    expect(tentar(`update public.agent_inbox_items set conversation_id = '${CONV.CB}' where id = '${id}'`)).toMatch(/violates foreign key constraint/i);
    expect(tentar(`update public.agent_inbox_items set conversation_id = '${CONV.C1}' where id = '${id}'`)).toBeNull();
  });
  it("aviso de PLATAFORMA (organization_id nulo) continua entrando sem conversa (RNF-3)", () => {
    backfill();
    expect(tentar(`insert into public.agent_inbox_items (organization_id, kind, severity, title) values (null, 'other', 'info', 'plataforma')`)).toBeNull();
  });

  /**
   * O DEFEITO QUE A T3.3 MEDIU NA VERSÃO COM GATILHO: um `agent` que já não vê a conversa (transferida a OUTRO, em modo `own`)
   * e grava uma linha que a cita. A FK não passa pela RLS de quem insere: o insert tem de passar. SESSÃO REAL
   * (`authenticated` + claims). O kind é `next_action_ambiguous`, o único que a sessão de um `agent` pode inserir hoje
   * (policy restritiva `agent_inbox_items_insert_agent`).
   */
  for (const modo of ["own_and_unassigned", "own"] as const) {
    it(`regressão (modo ${modo}): o agent que NÃO vê a conversa grava o aviso que a cita`, () => {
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
        insert into public.agent_inbox_items (id, organization_id, kind, severity, title, ref_kind, ref_id, conversation_id)
          values ('${id}', '${ORG_A}', 'next_action_ambiguous', 'warn', 'sessao real', 'conversation', '${CONV.CTRANSF}', '${CONV.CTRANSF}');`);
      expect(conversaDe(id), "a linha do aviso se perdeu").toBe(CONV.CTRANSF);
    });
  }
});

describe("CA-6 · apagar a conversa não apaga o aviso", () => {
  it("a FK é `on delete set null (conversation_id)`, com a lista de colunas", () => {
    backfill();
    const def = sql(`select pg_get_constraintdef(oid) from pg_constraint where conname = 'agent_inbox_items_conversation_fkey'`);
    expect(def).toMatch(/FOREIGN KEY \(conversation_id, organization_id\) REFERENCES conversations\(id, organization_id\)/i);
    expect(def).toMatch(/ON DELETE SET NULL \(conversation_id\)/i);
  });

  it("`delete from conversations` (service_role) deixa o aviso com conversation_id nulo e a organização intacta", () => {
    backfill();
    const id = u(3200);
    sql(`insert into public.agent_inbox_items (id, organization_id, kind, severity, title, ref_kind, ref_id, conversation_id)
         values ('${id}', '${ORG_A}', 'capabilities_missing', 'critical', 'a apagar', 'conversation', '${CONV.CDEL}', '${CONV.CDEL}')`);
    expect(conversaDe(id)).toBe(CONV.CDEL);
    sql(`set role service_role; delete from public.conversations where id = '${CONV.CDEL}';`);
    expect(sql(`select count(*) from public.agent_inbox_items where id = '${id}'`)).toBe("1");
    expect(conversaDe(id)).toBeNull();
    expect(sql(`select organization_id from public.agent_inbox_items where id = '${id}'`)).toBe(ORG_A);
  });
});

describe("CA-8 · só grava: o apêndice não cria função, gatilho, policy, grant nem CHECK (RNF-1)", () => {
  it("o texto do bloco, sem comentários, não os menciona", () => {
    const bloco = blocoDaMigration().replace(/--.*$/gm, "");
    expect(bloco).not.toMatch(/create\s+(or\s+replace\s+)?function/i);
    expect(bloco).not.toMatch(/create\s+(or\s+replace\s+)?trigger/i);
    expect(bloco).not.toMatch(/create\s+policy|drop\s+policy|alter\s+policy/i);
    expect(bloco).not.toMatch(/\bgrant\b|\brevoke\b/i);
    expect(bloco).not.toMatch(/security\s+definer/i);
    expect(bloco).not.toMatch(/\bcheck\s*\(/i);
  });

  it("o bloco NÃO toca o CHECK de `kind` (vocabulário de avisos, que tem dono e guarda próprios)", () => {
    const bloco = blocoDaMigration().replace(/--.*$/gm, "");
    expect(bloco).not.toMatch(/agent_inbox_items_kind_check/);
  });
});
