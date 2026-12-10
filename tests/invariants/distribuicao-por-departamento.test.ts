/**
 * PRD-02 (#68, spec A): o rodízio distribui só entre os membros do departamento da CONVERSA — rodado de ponta a ponta
 * contra o Postgres real, com o distribuidor de verdade (`runRoutingWorker`) e as funções SQL instaladas pelo baseline.
 *
 *  - CA-08 (aceite 1 da #68): dois membros disponíveis em A e um atendente de B também disponível; quatro conversas de A:
 *    cada membro de A recebe duas e o de B, nenhuma.
 *  - CA-09 (RF-03): só o atendente de B disponível: a conversa de A fica sem dono; quando um membro de A fica disponível,
 *    a rodada seguinte a entrega a ele.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Pool } from "pg";

import { createAdminClient } from "@/lib/supabase/admin";
import { runRoutingWorker } from "@/lib/routing/worker";

import { routingPgSupabase } from "../support/routing-pg-supabase";
import {
  seedGov,
  GOV_ORG as org,
  GOV_AGENT_A as ana,
  GOV_AGENT_B as bruno,
  GOV_MANAGER as gil,
  GOV_SESSION as canal,
} from "./gov-helpers";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));

const pool = new Pool({ connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT}/postgres`, max: 5 });
const query = (text: string, args: unknown[] = []) => pool.query(text, args);

// Namespace próprio (dddddddd-): idempotente e sem colidir com os outros arquivos de invariante, que rodam em paralelo.
const SETOR_A = "dddddddd-0000-4000-8000-00000000000a";
const SETOR_B = "dddddddd-0000-4000-8000-00000000000b";
const contato = (n: number) => `dddddddd-1111-4000-8000-00000000000${n}`;
const conversa = (n: number) => `dddddddd-2222-4000-8000-00000000000${n}`;
const CONVERSAS = [1, 2, 3, 4].map(conversa);

async function disponivel(user: string, sim: boolean) {
  await query(
    `insert into attendant_availability(organization_id,user_id,is_available,capacity,schedule) values($1,$2,$3,10,'{}')
       on conflict(organization_id,user_id) do update set is_available=$3,capacity=10,schedule='{}'`,
    [org, user, sim],
  );
}

async function rodar(vezes = 6) {
  const adapter = routingPgSupabase(pool);
  vi.mocked(createAdminClient).mockReturnValue(adapter.client as never);
  const resultados = [];
  for (let i = 0; i < vezes; i++) resultados.push(await runRoutingWorker({ now: new Date() }));
  expect(adapter.errors).toEqual([]);
  return resultados;
}

const donos = async () =>
  (await query("select id, assigned_to_user_id from conversations where organization_id=$1 and id=any($2)", [org, CONVERSAS])).rows as Array<{
    id: string;
    assigned_to_user_id: string | null;
  }>;

beforeAll(async () => {
  seedGov();
  await query("delete from conversations where organization_id=$1 and id=any($2)", [org, CONVERSAS]);
  await query("delete from departments where organization_id=$1 and id=any($2)", [org, [SETOR_A, SETOR_B]]);
  await query("insert into departments(id,organization_id,name) values($1,$3,'Setor A 68'),($2,$3,'Setor B 68')", [SETOR_A, SETOR_B, org]);
  await query("insert into department_members(organization_id,department_id,user_id) values($1,$2,$3),($1,$2,$4),($1,$5,$6)", [org, SETOR_A, ana, bruno, SETOR_B, gil]);
  for (const n of [1, 2, 3, 4]) {
    await query("insert into contacts(id,organization_id,display_name) values($1,$2,$3) on conflict do nothing", [contato(n), org, `Contato 68 ${n}`]);
  }
});
afterAll(async () => {
  await query("delete from conversations where organization_id=$1 and id=any($2)", [org, CONVERSAS]);
  await query("delete from departments where organization_id=$1 and id=any($2)", [org, [SETOR_A, SETOR_B]]);
  await pool.end();
});

beforeEach(async () => {
  // isolamento por setor LIGADO e rodízio ligado, número sem departamento (a conversa é que decide)
  await query(
    `update organizations set settings = coalesce(settings,'{}'::jsonb)
       || '{"department_isolation":{"enabled":true},"routing":{"mode":"round_robin","max_retries":3,"backoff_seconds":1}}'::jsonb where id=$1`,
    [org],
  );
  await query("update channel_sessions set department_id=null where id=$1", [canal]);
  await query("delete from channel_routing_policies where organization_id=$1", [org]);
  await query("delete from event_log where organization_id=$1 and event_type='conversation.routing_requested' and entity_id=any($2)", [org, CONVERSAS]);
  await query("delete from conversations where organization_id=$1 and id=any($2)", [org, CONVERSAS]);
  for (const n of [1, 2, 3, 4]) {
    await query(
      "insert into conversations(id,organization_id,contact_id,channel_session_id,status,department_id) values($1,$2,$3,$4,'open',$5)",
      [conversa(n), org, contato(n), canal, SETOR_A],
    );
  }
  await query("update user_organizations set revoked_at=null where organization_id=$1 and user_id=any($2)", [org, [ana, bruno, gil]]);
  await query("update conversations set assigned_to_user_id=null,assignee_kind=null where organization_id=$1 and assigned_to_user_id=any($2)", [org, [ana, bruno, gil]]);
});

async function pedirDistribuicao() {
  for (const c of CONVERSAS) await query("select fn_request_channel_routing($1,$2)", [org, c]);
}

describe("distribuição por departamento da conversa (spec 68)", () => {
  it("CA-08: dois membros de A e um atendente de B disponíveis — quatro conversas de A: 2 + 2, e nenhuma para B", async () => {
    await disponivel(ana, true);
    await disponivel(bruno, true);
    await disponivel(gil, true);
    await pedirDistribuicao();

    await rodar();

    const porDono = new Map<string, number>();
    for (const c of await donos()) porDono.set(c.assigned_to_user_id ?? "fila", (porDono.get(c.assigned_to_user_id ?? "fila") ?? 0) + 1);
    expect(porDono.get(ana)).toBe(2);
    expect(porDono.get(bruno)).toBe(2);
    expect(porDono.get(gil) ?? 0).toBe(0);
    expect(porDono.has("fila")).toBe(false);
  });

  it("CA-09: só o atendente de B disponível — a conversa de A fica na fila; quando um membro de A fica disponível, a rodada seguinte a entrega", async () => {
    await disponivel(ana, false);
    await disponivel(bruno, false);
    await disponivel(gil, true);
    await pedirDistribuicao();

    const [primeira] = await rodar(1);
    expect(primeira!.outcomes.requeued_no_eligible).toBeGreaterThan(0);
    expect((await donos()).every((c) => c.assigned_to_user_id === null)).toBe(true); // ninguém de fora do setor recebeu

    await disponivel(ana, true);
    // a próxima tentativa está agendada para depois do backoff: libera para a rodada seguinte
    await query("update event_log set next_attempt_at=null where organization_id=$1 and event_type='conversation.routing_requested' and entity_id=any($2)", [org, CONVERSAS]);
    await rodar();

    const finais = await donos();
    expect(finais.every((c) => c.assigned_to_user_id === ana)).toBe(true);
    expect(finais.some((c) => c.assigned_to_user_id === gil)).toBe(false);
  });
});
