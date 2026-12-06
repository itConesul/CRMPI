import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import { decidirTransferenciaEntreSetores } from "@/lib/departamentos/transferencia-entre-setores";

import { sql } from "./gov-helpers";

/** T4b da #67, CA-8: o banco recusa atribuir para fora do setor e decide como a rota. */
const id = (g: string, n: number) => `4b600000-${g}-4000-8000-${String(n).padStart(12, "0")}`;
const ORG = id("0000", 1);
const CANAL = id("2222", 1);
const SETOR_A = id("5555", 1);
const SETOR_B = id("5555", 2);
const P = { agentA: id("1111", 1), agentA2: id("1111", 2), agentB: id("1111", 3), gestor: id("1111", 4) } as const;
type Quem = keyof typeof P;
const PAPEL: Record<Quem, "agent" | "manager"> = { agentA: "agent", agentA2: "agent", agentB: "agent", gestor: "manager" };
const SETORES: Record<Quem, string[]> = { agentA: [SETOR_A], agentA2: [SETOR_A], agentB: [SETOR_B], gestor: [] };

function interruptor(ligado: boolean): void {
  sql(`update public.organizations set settings = '{"visibility_mode":"all","department_isolation":{"enabled":${ligado}}}'::jsonb where id = '${ORG}';`);
}

function conversa(setor: string | null): string {
  const c = randomUUID();
  const contato = randomUUID();
  sql(`insert into public.contacts (id, organization_id, display_name) values ('${contato}', '${ORG}', 'rb');
       insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, department_id)
       values ('${c}', '${ORG}', '${contato}', '${CANAL}', 'open', ${setor ? `'${setor}'` : "null"});`);
  return c;
}

/** `true` = o banco aceitou. Qualquer erro que não seja o da regra relança. */
function atribui(quem: Quem, para: Quem | null, c: string, via: "funcao" | "update"): boolean {
  const alvo = para ? `'${P[para]}'` : "null";
  const dml =
    via === "funcao"
      ? `select count(*) from public.fn_conversation_assign('${ORG}', '${c}', ${alvo}, 'transfer');`
      : `update public.conversations set assigned_to_user_id = ${alvo} where id = '${c}';`;
  try {
    sql(`set role authenticated; select set_config('request.jwt.claims', '{"sub":"${P[quem]}"}', false); ${dml}`);
    return true;
  } catch (err) {
    if (String((err as { stderr?: unknown }).stderr ?? "").includes("assignee_outside_department")) return false;
    throw err;
  }
}

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ${(Object.keys(P) as Quem[]).map((q) => `('${P[q]}', 'rb-${q}@invariant.test')`).join(", ")}
      on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values ('${ORG}', 'regra-b', 'Regra B', 'RB') on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ${(Object.keys(P) as Quem[]).map((q) => `('${P[q]}', '${ORG}', '${PAPEL[q]}', now())`).join(", ")} on conflict do nothing;
    insert into public.departments (id, organization_id, name) values ('${SETOR_A}', '${ORG}', 'A'), ('${SETOR_B}', '${ORG}', 'B') on conflict do nothing;
    insert into public.department_members (organization_id, department_id, user_id) values
      ('${ORG}', '${SETOR_A}', '${P.agentA}'), ('${ORG}', '${SETOR_A}', '${P.agentA2}'), ('${ORG}', '${SETOR_B}', '${P.agentB}') on conflict do nothing;
    do $v$ begin
      insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
        values ('${CANAL}', '${ORG}', 'regra-b', '\\x00'::bytea);
    exception when unique_violation then null; end $v$;
  `);
});

describe("CA-8 · regra B no banco (RF-12)", () => {
  const MATRIZ: Array<[boolean, string | null, Quem, Quem]> = [
    [true, SETOR_A, "agentA", "agentB"],
    [true, SETOR_A, "agentA", "agentA2"],
    [true, SETOR_A, "agentA", "gestor"],
    [true, SETOR_A, "gestor", "agentB"],
    [true, null, "agentA", "agentB"],
    [false, SETOR_A, "agentA", "agentB"],
  ];

  it.each(MATRIZ)("interruptor %s, setor %s, %s atribui a %s: igual à rota, pela função e por update", (ligado, setor, quem, para) => {
    interruptor(ligado);
    const esperado = decidirTransferenciaEntreSetores({
      papel: PAPEL[quem],
      setorLigado: ligado,
      setorDaConversa: setor,
      papelDoDestino: PAPEL[para],
      setoresDoDestino: SETORES[para],
    }).permitida;
    expect(atribui(quem, para, conversa(setor), "funcao")).toBe(esperado);
    expect(atribui(quem, para, conversa(setor), "update")).toBe(esperado);
  });

  it("recusa não muda o dono; liberar e service_role passam", () => {
    interruptor(true);
    const c = conversa(SETOR_A);
    expect(atribui("agentA", "agentB", c, "funcao")).toBe(false);
    expect(sql(`select coalesce(assigned_to_user_id::text, 'sem dono') from public.conversations where id = '${c}'`)).toBe("sem dono");
    expect(atribui("agentA", null, c, "funcao")).toBe(true);
    expect(() => sql(`update public.conversations set assigned_to_user_id = '${P.agentB}' where id = '${c}';`)).not.toThrow();
  });
});
