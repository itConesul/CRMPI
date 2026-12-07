import { mkdirSync, writeFileSync } from "node:fs";
import * as http from "node:http";
import type { AddressInfo } from "node:net";

import { beforeAll, describe, expect, it } from "vitest";

import { registerAction } from "@/lib/automation/actions";
import { executeCallWebhook } from "@/lib/automation/actions/call-webhook";
import { AUTOMATION_CONSUMER_KEY, runAutomationForEvent } from "@/lib/automation/engine";
import { ENTITY_KIND_DO_TRIGGER_DE_LEAD, GATILHOS_DE_DESFECHO } from "@/lib/automation/gatilhos-de-desfecho";
import type { ActionCtx } from "@/lib/automation/types";
import type { EventRow } from "@/lib/event-log/dispatcher";

import { fakeAdminClient, sqlString } from "./fake-admin-sql";
import { GOV_AGENT_A, GOV_CONTACT_1, GOV_ORG, GOV_PIPELINE, GOV_STAGE, lastLine, seedGov, sql } from "./gov-helpers";

/**
 * PR0 da spec 263 — o motor de automação escuta `lead.won`, `lead.lost` e `lead.assigned`.
 *
 * Esses três eventos nascem SÓ no trigger de banco `fn_emit_event_on_lead_change`. Aqui o evento é produzido pelo
 * trigger de verdade (um UPDATE em `crm_leads`), lido do `event_log` como o drain o leria, e entregue ao motor.
 * O admin client é o fake que traduz para SQL (o Postgres efêmero não tem PostgREST).
 */

const L_WON = "eeeeeeee-0000-4000-8000-000000000001";
const L_LOST = "eeeeeeee-0000-4000-8000-000000000002";
const L_ASSIGN = "eeeeeeee-0000-4000-8000-000000000003";
const L_PESSOA = "eeeeeeee-0000-4000-8000-000000000004";
const L_RAJADA = "eeeeeeee-0000-4000-8000-000000000005";
const L_OUTRO = "eeeeeeee-0000-4000-8000-000000000006";
const L_HOOK = "eeeeeeee-0000-4000-8000-000000000007";
const R_WON = "eeeeeeee-1111-4000-8000-000000000001";
const R_LOST = "eeeeeeee-1111-4000-8000-000000000002";
const R_ASSIGN = "eeeeeeee-1111-4000-8000-000000000003";
const R_HOOK = "eeeeeeee-1111-4000-8000-000000000004";

interface Capturado {
  evento: string;
  payload: Record<string, unknown>;
  lead?: Record<string, unknown>;
  contact?: Record<string, unknown>;
  pipeline?: Record<string, unknown>;
  stage?: Record<string, unknown>;
}
const capturas: Capturado[] = [];
registerAction({
  type: "capturar_contexto",
  async execute(ctx: ActionCtx) {
    capturas.push({
      evento: ctx.event.event_type,
      payload: ctx.event.payload,
      lead: ctx.context.lead as Record<string, unknown> | undefined,
      contact: ctx.context.contact as Record<string, unknown> | undefined,
      pipeline: ctx.context.pipeline as Record<string, unknown> | undefined,
      stage: ctx.context.stage as Record<string, unknown> | undefined,
    });
    return { type: "capturar_contexto", status: "success" };
  },
});

/** O corpo e os cabeçalhos que o receptor HTTP real recebeu. */
const recebidos: Array<{ headers: http.IncomingHttpHeaders; body: string }> = [];
let receptor: http.Server;
let receptorUrl = "";
// `call_webhook` real, só com o guard anti-SSRF desligado: o receptor é 127.0.0.1 e o guard (certo) o recusa.
registerAction({
  type: "call_webhook_local",
  execute: (ctx, config) => executeCallWebhook(ctx, config, { skipUrlCheck: true, retryDelaysMs: [] }),
});

function eventoDoTrigger(tipo: string, leadId: string): EventRow {
  const out = sql(`
    select row_to_json(e) from (
      select id, organization_id, event_type, entity_kind, entity_id, payload, metadata, consumed_by, attempts, created_at
        from public.event_log
       where entity_id = ${sqlString(leadId)} and event_type = ${sqlString(tipo)}
       order by created_at desc limit 1) e;`);
  const linha = lastLine(out);
  if (!linha) throw new Error(`o trigger não emitiu ${tipo} para ${leadId}`);
  return JSON.parse(linha) as EventRow;
}

function runsDe(ruleId: string): Array<{ status: string }> {
  const out = sql(
    `select coalesce(json_agg(t), '[]') from (select status from public.automation_rule_runs where rule_id = ${sqlString(ruleId)} order by created_at) t;`,
  );
  return JSON.parse(out || "[]");
}

beforeAll(async () => {
  seedGov();
  const lead = (id: string, titulo: string) =>
    `insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, contact_id, title)
       values ('${id}', '${GOV_ORG}', '${GOV_PIPELINE}', '${GOV_STAGE}', '${GOV_CONTACT_1}', '${titulo}')
       on conflict do nothing;`;
  sql(`
    ${lead(L_WON, "Desfecho ganho")}
    ${lead(L_LOST, "Desfecho perdido")}
    ${lead(L_ASSIGN, "Desfecho atribuido")}
    ${lead(L_PESSOA, "Criado por regra, ganho por pessoa")}
    ${lead(L_RAJADA, "Rajada")}
    ${lead(L_OUTRO, "Outro negocio")}
    ${lead(L_HOOK, "Webhook")}
    insert into public.automation_rules (id, organization_id, name, trigger_event, conditions, actions, is_active)
      values
        ('${R_WON}', '${GOV_ORG}', 'ganho', 'lead.won', '[]'::jsonb, '[{"type":"capturar_contexto"}]'::jsonb, true),
        ('${R_LOST}', '${GOV_ORG}', 'perda', 'lead.lost', '[]'::jsonb, '[{"type":"capturar_contexto"}]'::jsonb, true),
        ('${R_ASSIGN}', '${GOV_ORG}', 'atribuicao', 'lead.assigned', '[]'::jsonb, '[{"type":"capturar_contexto"}]'::jsonb, true)
      on conflict do nothing;
  `);
  receptor = http.createServer((req, res) => {
    const partes: Buffer[] = [];
    req.on("data", (c: Buffer) => partes.push(c));
    req.on("end", () => {
      recebidos.push({ headers: req.headers, body: Buffer.concat(partes).toString("utf8") });
      res.statusCode = 200;
      res.end("ok");
    });
  });
  await new Promise<void>((ok) => receptor.listen(0, "127.0.0.1", ok));
  receptorUrl = `http://127.0.0.1:${(receptor.address() as AddressInfo).port}/hook`;
  sql(`
    insert into public.automation_rules (id, organization_id, name, trigger_event, conditions, actions, is_active)
      values ('${R_HOOK}', '${GOV_ORG}', 'avisar agents_law', 'lead.won', '[{"field":"lead.title","op":"eq","value":"Webhook"}]'::jsonb,
        ${sqlString(JSON.stringify([{ type: "call_webhook_local", config: { url: receptorUrl, secret: "segredo-de-teste" } }]))}::jsonb, true)
      on conflict do nothing;
  `);
});

describe("o trigger de banco e o motor concordam sobre ganho, perda e atribuição", () => {
  it("MEDIÇÃO: o trigger grava entity_kind='lead' nos três eventos (não 'crm_lead')", () => {
    sql(`update public.crm_leads set status='won', closed_at=now() where id='${L_WON}';`);
    sql(`update public.crm_leads set status='lost', lost_reason='price', closed_at=now() where id='${L_LOST}';`);
    sql(`update public.crm_leads set owner_user_id='${GOV_AGENT_A}' where id='${L_ASSIGN}';`);
    for (const [tipo, lead] of [
      ["lead.won", L_WON],
      ["lead.lost", L_LOST],
      ["lead.assigned", L_ASSIGN],
    ] as const) {
      expect(eventoDoTrigger(tipo, lead).entity_kind).toBe(ENTITY_KIND_DO_TRIGGER_DE_LEAD);
    }
    expect(GATILHOS_DE_DESFECHO).toEqual(["lead.won", "lead.lost", "lead.assigned"]);
  });

  it("lead.won: a regra dispara e o contexto traz negócio, contato, funil e etapa", async () => {
    const r = await runAutomationForEvent(fakeAdminClient(), eventoDoTrigger("lead.won", L_WON));
    expect(r).toEqual({ consumer_key: AUTOMATION_CONSUMER_KEY, status: "ok" });
    expect(runsDe(R_WON).map((x) => x.status)).toEqual(["success"]);
    const c = capturas.find((x) => x.evento === "lead.won" && x.lead?.id === L_WON)!;
    expect(c.contact?.id).toBe(GOV_CONTACT_1);
    expect(c.pipeline?.id).toBe(GOV_PIPELINE);
    expect(c.stage?.id).toBe(GOV_STAGE);
  });

  it("lead.lost: dispara com o motivo da perda no contexto", async () => {
    const r = await runAutomationForEvent(fakeAdminClient(), eventoDoTrigger("lead.lost", L_LOST));
    expect(r).toEqual({ consumer_key: AUTOMATION_CONSUMER_KEY, status: "ok" });
    expect(runsDe(R_LOST).map((x) => x.status)).toEqual(["success"]);
    const c = capturas.find((x) => x.evento === "lead.lost")!;
    expect(c.payload.lost_reason).toBe("price");
    expect(c.lead?.lost_reason).toBe("price");
    expect(c.pipeline?.id).toBe(GOV_PIPELINE);
  });

  it("lead.assigned: dispara com o responsável anterior e o novo", async () => {
    const r = await runAutomationForEvent(fakeAdminClient(), eventoDoTrigger("lead.assigned", L_ASSIGN));
    expect(r).toEqual({ consumer_key: AUTOMATION_CONSUMER_KEY, status: "ok" });
    expect(runsDe(R_ASSIGN).map((x) => x.status)).toEqual(["success"]);
    const c = capturas.find((x) => x.evento === "lead.assigned")!;
    expect(c.payload.from_user_id).toBeNull();
    expect(c.payload.to_user_id).toBe(GOV_AGENT_A);
    expect(c.contact?.id).toBe(GOV_CONTACT_1);
  });
});

describe("anti-laço nos três gatilhos novos", () => {
  it("evento causado por regra (caused_by_rule) NÃO dispara regra", async () => {
    const antes = runsDe(R_WON).length;
    const row = { ...eventoDoTrigger("lead.won", L_WON), metadata: { caused_by_rule: R_WON } };
    const r = await runAutomationForEvent(fakeAdminClient(), row);
    expect(r).toEqual({ consumer_key: AUTOMATION_CONSUMER_KEY, status: "skipped", detail: "caused_by_rule" });
    expect(runsDe(R_WON).length).toBe(antes);
  });

  it("Q-10: ganho feito por PESSOA num card que FOI criado por regra dispara as regras normalmente", async () => {
    // O card nasce por regra: o lead.created dele carrega o carimbo e é pulado (profundidade 1).
    sql(`select public.emit_event('lead.created', 'crm_lead', '${L_PESSOA}', '{}'::jsonb,
           '{"caused_by_rule":"${R_WON}","request_id":"rule:${R_WON}"}'::jsonb, '${GOV_ORG}');`);
    const criacao = eventoDoTrigger("lead.created", L_PESSOA);
    expect((await runAutomationForEvent(fakeAdminClient(), criacao)).detail).toBe("caused_by_rule");

    // Depois uma pessoa marca o card como ganho: o evento do trigger não tem carimbo nenhum.
    const antes = runsDe(R_WON).length;
    sql(`update public.crm_leads set status='won', closed_at=now() where id='${L_PESSOA}';`);
    const r = await runAutomationForEvent(fakeAdminClient(), eventoDoTrigger("lead.won", L_PESSOA));
    expect(r.status).toBe("ok");
    expect(runsDe(R_WON).length).toBe(antes + 1);
  });

  it("disjuntor: a 6ª atribuição do MESMO negócio em 1 minuto é pulada; outro negócio segue normal", async () => {
    for (let i = 0; i < 6; i += 1) {
      sql(`update public.crm_leads set owner_user_id=${i % 2 === 0 ? `'${GOV_AGENT_A}'` : "null"} where id='${L_RAJADA}';`);
    }
    const n = Number(lastLine(sql(`select count(*) from public.event_log where entity_id='${L_RAJADA}' and event_type='lead.assigned';`)));
    expect(n).toBe(6);
    const antes = runsDe(R_ASSIGN).length;
    const r = await runAutomationForEvent(fakeAdminClient(), eventoDoTrigger("lead.assigned", L_RAJADA));
    expect(r).toEqual({ consumer_key: AUTOMATION_CONSUMER_KEY, status: "skipped", detail: "event_burst_guard" });
    expect(runsDe(R_ASSIGN).length).toBe(antes);

    sql(`update public.crm_leads set owner_user_id='${GOV_AGENT_A}' where id='${L_OUTRO}';`);
    const normal = await runAutomationForEvent(fakeAdminClient(), eventoDoTrigger("lead.assigned", L_OUTRO));
    expect(normal.status).toBe("ok");
    expect(runsDe(R_ASSIGN).length).toBe(antes + 1);
  });
});

describe("contrato do webhook (agents_law): envelope e assinatura intactos, com receptor HTTP real", () => {
  it("lead.won chega como {event, occurred_at, data} com X-Deskcomm-Event e HMAC-SHA256 do corpo cru", async () => {
    sql(`update public.crm_leads set status='won', closed_at=now(), value_cents=150000 where id='${L_HOOK}';`);
    const r = await runAutomationForEvent(fakeAdminClient(), eventoDoTrigger("lead.won", L_HOOK));
    expect(r.status).toBe("ok");
    expect(recebidos).toHaveLength(1);
    const { headers, body } = recebidos[0]!;
    const corpo = JSON.parse(body) as { event: string; occurred_at: string; data: Record<string, unknown> };
    // Evidência pedida no PR: o corpo e os cabeçalhos reais que o receptor recebeu (pasta fora do git).
    mkdirSync(".superpowers/evidence", { recursive: true });
    writeFileSync(
      ".superpowers/evidence/pr0-webhook-lead-won.json",
      JSON.stringify({ headers: { "x-deskcomm-event": headers["x-deskcomm-event"], "x-deskcomm-signature": headers["x-deskcomm-signature"] }, corpo }, null, 2),
    );

    expect(Object.keys(corpo).sort()).toEqual(["data", "event", "occurred_at"]);
    expect(corpo.event).toBe("lead.won");
    expect(headers["x-deskcomm-event"]).toBe("lead.won");
    const lead = corpo.data.lead as Record<string, unknown>;
    const contato = corpo.data.contact as Record<string, unknown>;
    expect(lead.id).toBe(L_HOOK);
    expect(contato.id).toBe(GOV_CONTACT_1);
    expect(lead.pipeline_id).toBe(GOV_PIPELINE);
    expect(lead.stage_id).toBe(GOV_STAGE);
    expect(lead.status).toBe("won");
    expect(corpo.data.lead_id).toBe(L_HOOK);

    const { createHmac } = await import("node:crypto");
    expect(headers["x-deskcomm-signature"]).toBe(createHmac("sha256", "segredo-de-teste").update(body).digest("hex"));
    receptor.close();
  });
});
