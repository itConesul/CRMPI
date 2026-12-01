import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { replyFixture } from "../support/autonomia-fixture";
import { GOV_AGENT_A, GOV_AGENT_B, seedGov } from "./gov-helpers";

/**
 * #176 — o contador de não lidas é do titular. Resposta que não é dele não o zera,
 * nem na hora (recibo da resposta de IA aprovada) nem no update.sh seguinte
 * (os recálculos que o baseline repete a cada atualização).
 */
const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 4,
});
beforeAll(() => seedGov());
afterAll(() => pool.end());

/** Aprova (como GOV_AGENT_A) e reconhece uma resposta de IA; devolve o contador depois. */
async function contadorAposRecibo(titular: string | null): Promise<number> {
  const f = await replyFixture(pool);
  const message = randomUUID();
  const ledger = randomUUID();
  const draft = (
    await pool.query("select * from fn_reply_begin($1,$2,$3,$4,$5)", [f.org, f.conversation, f.agent, f.version, randomUUID()])
  ).rows[0];
  await pool.query("update ai_reply_drafts set status='pending',original_body='ok',edited_body='ok' where id=$1", [draft.id]);

  const actor = await pool.connect();
  let job: string;
  try {
    await actor.query("begin");
    await actor.query("set local role authenticated");
    await actor.query("select set_config('request.jwt.claims',$1,true)", [
      JSON.stringify({ sub: GOV_AGENT_A, role: "authenticated", aal: "aal1" }),
    ]);
    job = (
      await actor.query("select fn_reply_action($1,$2,$3,'approve','ok',null) id", [f.org, draft.id, String(draft.revision)])
    ).rows[0].id;
    await actor.query("commit");
  } finally {
    actor.release();
  }

  const acquired = (
    await pool.query(
      "update job_queue set status='running',locked_by='receipt-worker',locked_at=clock_timestamp() where id=$1 returning locked_at::text t",
      [job],
    )
  ).rows[0].t;
  await pool.query("insert into send_ledger(id,organization_id,contact_id,job_id,seq,body_hash) values($1,$2,$3,$4,1,'hash')", [
    ledger,
    f.org,
    f.contact,
    job,
  ]);
  await pool.query(
    "insert into messages(id,organization_id,conversation_id,contact_id,channel_session_id,direction,type,status,body,metadata,sent_via) values($1,$2,$3,$4,$5,'outbound','text','sending','ok',$6,'ai')",
    [message, f.org, f.conversation, f.contact, f.channel, JSON.stringify({ idempotency_key: ledger })],
  );
  // Direto no dado, depois da aprovação: o que se mede é só o efeito do recibo.
  await pool.query("update conversations set assigned_to_user_id=$1, unread_count_for_assignee=3 where id=$2", [
    titular,
    f.conversation,
  ]);

  const receipt = (
    await pool.query("select fn_reply_record_receipt($1,$2,$3,$4,$5,$6) receipt", [
      f.org,
      job,
      "receipt-worker",
      acquired,
      message,
      `recibo-${message}`,
    ])
  ).rows[0].receipt;
  expect(receipt).toMatchObject({ status: "sent" });
  return (await pool.query("select unread_count_for_assignee n from conversations where id=$1", [f.conversation])).rows[0].n;
}

describe("recibo da resposta de IA aprovada", () => {
  it("aprovada por quem não é o titular mantém o contador", async () => {
    expect(await contadorAposRecibo(GOV_AGENT_B)).toBe(3);
  });
  it("aprovada pelo próprio titular zera", async () => {
    expect(await contadorAposRecibo(GOV_AGENT_A)).toBe(0);
  });
  it("em conversa sem titular zera", async () => {
    expect(await contadorAposRecibo(null)).toBe(0);
  });
});

describe("recálculos que o baseline repete a cada update.sh", () => {
  const baseline = readFileSync(resolve(__dirname, "../../supabase/baseline.sql"), "utf8").replace(/\r\n/g, "\n");
  const recalculos = baseline.match(/^update public\.conversations c\nset unread_count_for_assignee = [\s\S]*?;$/gm) ?? [];

  it("não reescrevem o contador de conversa com titular", async () => {
    expect(recalculos.length).toBeGreaterThanOrEqual(2);
    const f = await replyFixture(pool);
    // Contador preservado depois de uma saída posterior à mensagem do cliente.
    await pool.query(
      "update conversations set assigned_to_user_id=$1, unread_count_for_assignee=3, last_outbound_at=now() where id=$2",
      [GOV_AGENT_A, f.conversation],
    );
    for (const comando of recalculos) await pool.query(comando);
    const n = (await pool.query("select unread_count_for_assignee n from conversations where id=$1", [f.conversation])).rows[0].n;
    expect(n).toBe(3);
  });
});
