import { beforeEach, describe, expect, it, vi } from "vitest";

const avisos = vi.hoisted(() => ({ warn: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn: avisos.warn, info: vi.fn(), error: vi.fn() } }));

import { insertInboxItem } from "@/lib/agent-engine/db/repository";

import {
  AVISOS_DE_CONVERSA,
  AVISOS_MISTOS,
  ehAvisoDeConversa,
  montaAvisoDeConversa,
} from "./aviso-de-conversa";

const ORG = "11111111-1111-4111-8111-111111111111";
const CONVERSA = "22222222-2222-4222-8222-222222222222";
const CONTATO = "33333333-3333-4333-8333-333333333333";

/** O `pg` de mentira: guarda a última consulta e devolve uma linha. */
function dbFalso() {
  const chamadas: Array<{ sql: string; params: unknown[] }> = [];
  return {
    chamadas,
    db: {
      query: vi.fn(async (sql: string, params: unknown[]) => {
        chamadas.push({ sql, params });
        return { rows: [{ id: "x", conversation_id: params[7] ?? null }] };
      }),
    } as never,
  };
}

beforeEach(() => avisos.warn.mockClear());

describe("CA-4 · o aviso de conversa sem `conversationId` não compila, e o `null` grava e avisa", () => {
  it("(tipo) os cinco kinds de conversa EXIGEM conversationId; os demais e os mistos não", async () => {
    const { db } = dbFalso();
    // @ts-expect-error kind de conversa sem conversationId: tem de ser erro de compilação
    await insertInboxItem(db, ORG, { kind: "promise_unfulfilled", title: "t", refKind: "conversation", refId: CONVERSA });
    // @ts-expect-error o mesmo para os outros quatro: snooze_expired
    await insertInboxItem(db, ORG, { kind: "snooze_expired", title: "t" });
    // `null` explícito compila: é a decisão consciente de "não há conversa".
    await insertInboxItem(db, ORG, { kind: "message_send_stuck", title: "t", conversationId: null });
    // `handoff` e `job_dead` são MISTOS: não exigem (T3.3b, 02-design §1.1).
    await insertInboxItem(db, ORG, { kind: "handoff", title: "t", refKind: "contact", refId: CONTATO });
    await insertInboxItem(db, ORG, { kind: "job_dead", title: "t", refKind: "job_queue", refId: CONVERSA });
    expect(true).toBe(true);
  });

  it("grava a conversa na coluna `conversation_id` (insert sem dedupe)", async () => {
    const { db, chamadas } = dbFalso();
    await insertInboxItem(db, ORG, { kind: "capabilities_missing", title: "t", conversationId: CONVERSA });
    expect(chamadas[0]!.sql).toMatch(/insert into agent_inbox_items \([^)]*conversation_id\)/);
    expect(chamadas[0]!.params[7]).toBe(CONVERSA);
    expect(avisos.warn).not.toHaveBeenCalled();
  });

  it("grava a conversa com dedupe, e o dedupe NÃO olha `conversation_id` (continua por kind e ref)", async () => {
    const { db, chamadas } = dbFalso();
    await insertInboxItem(
      db,
      ORG,
      { kind: "handoff", title: "t", refKind: "contact", refId: CONTATO, conversationId: CONVERSA },
      "kind_e_ref",
    );
    const { sql, params } = chamadas[0]!;
    expect(params[7]).toBe(CONVERSA);
    expect(params[8]).toBe(true); // a bandeira do dedupe por (kind, ref), agora o $9
    const where = sql.slice(sql.indexOf("where not exists"));
    expect(where, "o dedupe do handoff continua pelo CONTATO: olhar a conversa abriria um aviso por conversa").not.toMatch(/conversation_id/);
    expect(where).toMatch(/ref_kind is not distinct from \$6 and ref_id is not distinct from \$7/);
  });

  it("`null` num kind de conversa GRAVA a linha e avisa em log (o aviso é o sinal; perdê-lo é pior)", async () => {
    const { db, chamadas } = dbFalso();
    await insertInboxItem(db, ORG, { kind: "message_send_stuck", title: "t", conversationId: null });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]!.params[7]).toBeNull();
    expect(avisos.warn).toHaveBeenCalledWith("inbox.aviso_sem_conversa", { kind: "message_send_stuck", organization_id: ORG });
  });

  it("`handoff` sem conversa NÃO avisa: é misto, e o emissor antigo não a tem", async () => {
    const { db } = dbFalso();
    await insertInboxItem(db, ORG, { kind: "handoff", title: "t", refKind: "contact", refId: CONTATO });
    expect(avisos.warn).not.toHaveBeenCalled();
  });
});

describe("montaAvisoDeConversa · para os emissores que inserem pelo supabase-js", () => {
  const linha = { organization_id: ORG, kind: "snooze_expired" as const, severity: "info", title: "t" };

  it("devolve a linha com a conversa", () => {
    expect(montaAvisoDeConversa(linha, CONVERSA)).toEqual({ ...linha, conversation_id: CONVERSA });
    expect(avisos.warn).not.toHaveBeenCalled();
  });

  it("`null` num kind de conversa devolve a linha com null e avisa; num kind misto, não", () => {
    expect(montaAvisoDeConversa(linha, null).conversation_id).toBeNull();
    expect(avisos.warn).toHaveBeenCalledTimes(1);
    avisos.warn.mockClear();
    expect(montaAvisoDeConversa({ ...linha, kind: "handoff" as const }, null).conversation_id).toBeNull();
    expect(avisos.warn).not.toHaveBeenCalled();
  });
});

describe("a lista", () => {
  it("os cinco kinds, e `handoff`/`job_dead` fora, com motivo escrito", () => {
    expect([...AVISOS_DE_CONVERSA].sort()).toEqual(
      ["capabilities_missing", "message_send_stuck", "promise_unfulfilled", "routing_unassigned", "snooze_expired"],
    );
    expect(ehAvisoDeConversa("handoff")).toBe(false);
    expect(ehAvisoDeConversa("job_dead")).toBe(false);
    for (const motivo of Object.values(AVISOS_MISTOS)) expect(motivo.length).toBeGreaterThan(20);
  });
});
