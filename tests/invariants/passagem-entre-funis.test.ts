import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { countAs, sql, writeCountAs } from "./gov-helpers";

/**
 * A PASSAGEM DO NEGÓCIO GANHO ENTRE FUNIS NO BANCO (spec 263, PR7, migration 0265; CA-8, Q-10, Q-11a/b).
 * `fn_handoff_lead`: idempotente, transacional, cria o card de destino mesmo com card aberto lá, dono configurável, uma atividade
 * em cada card, corta a cadeia em 5 saltos. A tabela só é escrita pelo servidor; quem lê é quem vê um dos dois cards.
 * Namespace `0265aaaa`.
 */
const ORG = "0265aaaa-0000-4000-8000-000000000001";
const U = (n: number) => `0265aaaa-1111-4000-8000-00000000000${n}`;
const ADMIN = U(1), AG_A = U(2), AG_B = U(3), FORA = U(4);
const P_A = "0265aaaa-7777-4000-8000-000000000001";
const P_B = "0265aaaa-7777-4000-8000-000000000002";
const E_A = "0265aaaa-5555-4000-8000-000000000001";
const E_B = "0265aaaa-5555-4000-8000-000000000002";
const E_B_GANHO = "0265aaaa-5555-4000-8000-000000000003";
const P_C = "0265aaaa-7777-4000-8000-000000000003";
const E_C = "0265aaaa-5555-4000-8000-000000000004";
const RULE = "0265aaaa-9999-4000-8000-000000000001";
const CONTATO = "0265aaaa-2222-4000-8000-000000000001";
const L = (n: number) => `0265aaaa-8888-4000-8000-0000000000${String(n).padStart(2, "0")}`;

function falhaCom(script: string): string {
  try {
    sql(script);
  } catch (e) {
    const err = e as { stderr?: Buffer | string; message?: string };
    return String(err.stderr ?? "") + String(err.message ?? "");
  }
  throw new Error(`o comando passou:\n${script}`);
}

const ganho = (id: string, pipe: string, stage: string, owner = "null") =>
  `insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, contact_id, title, owner_user_id, status, closed_at)
     values ('${id}', '${ORG}', '${pipe}', '${stage}', '${CONTATO}', 'Negócio ${id.slice(-2)}', ${owner}, 'won', now()) on conflict do nothing`;
const passar = (origem: string, pipe = P_B, stage = E_B, modo = "none", dono = "null") =>
  sql(`select public.fn_handoff_lead('${ORG}', '${RULE}', '${origem}', '${pipe}', '${stage}', '${modo}', ${dono})::text`);

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ${[1, 2, 3, 4].map((n) => `('${U(n)}', 'pf-${n}@invariant.test')`).join(", ")} on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values ('${ORG}', 'pf-inv', 'Passagem', 'Passagem', '{"visibility_mode":"all"}'::jsonb) on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${AG_A}', '${ORG}', 'agent', now()), ('${AG_B}', '${ORG}', 'agent', now()) on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug) values ('${P_A}', '${ORG}', 'A', 'pf-a'), ('${P_B}', '${ORG}', 'B', 'pf-b'), ('${P_C}', '${ORG}', 'C', 'pf-c') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position, is_won) values
      ('${E_A}', '${ORG}', '${P_A}', 'Novo', 'novo', 1, false), ('${E_B}', '${ORG}', '${P_B}', 'Novo', 'novo', 1, false),
      ('${E_B_GANHO}', '${ORG}', '${P_B}', 'Ganho', 'ganho', 2, true), ('${E_C}', '${ORG}', '${P_C}', 'Novo', 'novo', 1, false) on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name) values ('${CONTATO}', '${ORG}', 'Cliente PF') on conflict do nothing;
    insert into public.automation_rules (id, organization_id, name, trigger_event) values ('${RULE}', '${ORG}', 'A para B', 'lead.won') on conflict do nothing;
  `);
});

describe("0265 · fn_handoff_lead", () => {
  it("cria o card em B com o contato e o título, grava o vínculo e uma atividade em CADA card", () => {
    sql(ganho(L(1), P_A, E_A));
    const r = JSON.parse(passar(L(1)));
    expect(r.created).toBe(true);
    expect(sql(`select pipeline_id::text || '/' || stage_id::text || '/' || status || '/' || contact_id::text from public.crm_leads where id = '${r.target_lead_id}'`)).toBe(`${P_B}/${E_B}/open/${CONTATO}`);
    expect(sql(`select count(*) from public.crm_lead_handoffs where source_lead_id = '${L(1)}' and target_lead_id = '${r.target_lead_id}'`)).toBe("1");
    expect(sql(`select string_agg(type, ',' order by type) from public.crm_lead_activities where type like 'handoff_%' and lead_id in ('${L(1)}', '${r.target_lead_id}')`)).toBe("handoff_in,handoff_out");
    expect(sql(`select status from public.crm_leads where id = '${L(1)}'`)).toBe("won"); // o de origem segue ganho
  });

  it("a chave inclui o funil de DESTINO: a mesma regra e o mesmo ganho para outro funil geram outro card (revisão do #275)", () => {
    sql(ganho(L(60), P_A, E_A));
    const b = JSON.parse(passar(L(60), P_B, E_B));
    const c = JSON.parse(passar(L(60), P_C, E_C));
    expect(c.created).toBe(true);
    expect(c.target_lead_id).not.toBe(b.target_lead_id);
    expect(sql(`select pipeline_id::text from public.crm_leads where id = '${c.target_lead_id}'`)).toBe(P_C);
    expect(sql(`select count(*) from public.crm_lead_handoffs where source_lead_id = '${L(60)}'`)).toBe("2");
    // e o MESMO destino de novo segue idempotente
    expect(JSON.parse(passar(L(60), P_C, E_C))).toEqual({ target_lead_id: c.target_lead_id, created: false });
    expect(sql(`select count(*) from public.crm_lead_handoffs where source_lead_id = '${L(60)}'`)).toBe("2");
  });

  it("o MESMO ganho entregue duas vezes: 1 card, 1 vínculo (CA-8)", () => {
    sql(ganho(L(2), P_A, E_A));
    const a = JSON.parse(passar(L(2)));
    const b = JSON.parse(passar(L(2)));
    expect(a.created).toBe(true);
    expect(b).toEqual({ target_lead_id: a.target_lead_id, created: false });
    expect(sql(`select count(*) from public.crm_lead_handoffs where source_lead_id = '${L(2)}'`)).toBe("1");
    expect(sql(`select count(*) from public.crm_leads where id = '${a.target_lead_id}'`)).toBe("1");
  });

  it("o contato que JÁ tem card aberto em B ganha outro mesmo assim (Q-11a)", () => {
    sql(ganho(L(3), P_A, E_A));
    const abertos = Number(sql(`select count(*) from public.crm_leads where contact_id = '${CONTATO}' and pipeline_id = '${P_B}' and status = 'open'`));
    expect(abertos).toBeGreaterThan(0);
    passar(L(3));
    expect(Number(sql(`select count(*) from public.crm_leads where contact_id = '${CONTATO}' and pipeline_id = '${P_B}' and status = 'open'`))).toBe(abertos + 1);
  });

  it("dono: sem dono (padrão), o mesmo de A, ou pessoa fixa (Q-11b); pessoa de fora é recusada", () => {
    sql(ganho(L(4), P_A, E_A, `'${AG_A}'`));
    expect(sql(`select owner_user_id is null from public.crm_leads where id = '${JSON.parse(passar(L(4), P_B, E_B, "none")).target_lead_id}'`)).toBe("t");
    sql(ganho(L(5), P_A, E_A, `'${AG_A}'`));
    expect(sql(`select owner_user_id::text from public.crm_leads where id = '${JSON.parse(passar(L(5), P_B, E_B, "same")).target_lead_id}'`)).toBe(AG_A);
    sql(ganho(L(6), P_A, E_A));
    expect(sql(`select owner_user_id::text from public.crm_leads where id = '${JSON.parse(passar(L(6), P_B, E_B, "fixed", `'${AG_B}'`)).target_lead_id}'`)).toBe(AG_B);
    sql(ganho(L(7), P_A, E_A));
    expect(falhaCom(`select public.fn_handoff_lead('${ORG}', '${RULE}', '${L(7)}', '${P_B}', '${E_B}', 'fixed', '${FORA}')`)).toMatch(/handoff_owner_invalid/);
    expect(sql(`select count(*) from public.crm_lead_handoffs where source_lead_id = '${L(7)}'`)).toBe("0"); // nada ficou pela metade
  });

  it("origem que não ganhou, destino inválido (etapa de ganho, de outro funil) e origem inexistente são recusados", () => {
    sql(`insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title) values ('${L(8)}', '${ORG}', '${P_A}', '${E_A}', 'aberto') on conflict do nothing`);
    expect(falhaCom(`select public.fn_handoff_lead('${ORG}', '${RULE}', '${L(8)}', '${P_B}', '${E_B}', 'none', null)`)).toMatch(/handoff_source_not_won/);
    sql(ganho(L(9), P_A, E_A));
    expect(falhaCom(`select public.fn_handoff_lead('${ORG}', '${RULE}', '${L(9)}', '${P_B}', '${E_B_GANHO}', 'none', null)`)).toMatch(/handoff_target_invalid/);
    expect(falhaCom(`select public.fn_handoff_lead('${ORG}', '${RULE}', '${L(9)}', '${P_B}', '${E_A}', 'none', null)`)).toMatch(/handoff_target_invalid/);
    expect(falhaCom(`select public.fn_handoff_lead('${ORG}', '${RULE}', '${L(99)}', '${P_B}', '${E_B}', 'none', null)`)).toMatch(/handoff_source_not_found/);
  });

  it("a cadeia é cortada em 5 saltos (Q-10): o 6º salto é recusado", () => {
    sql(ganho(L(10), P_A, E_A));
    let atual = L(10);
    for (let salto = 1; salto <= 5; salto++) {
      const alvoPipe = salto % 2 === 1 ? P_B : P_A;
      const alvoStage = salto % 2 === 1 ? E_B : E_A;
      const r = JSON.parse(passar(atual, alvoPipe, alvoStage));
      atual = r.target_lead_id;
      sql(`update public.crm_leads set status = 'won', closed_at = now() where id = '${atual}'`);
    }
    expect(falhaCom(`select public.fn_handoff_lead('${ORG}', '${RULE}', '${atual}', '${P_B}', '${E_B}', 'none', null)`)).toMatch(/handoff_chain_too_long/);
  });
});

describe("0265 · a tabela é só do servidor e legível por quem vê um dos cards", () => {
  it("ninguém escreve pela sessão; o atendente lê o vínculo de um card que vê", () => {
    expect(writeCountAs(ADMIN, `insert into public.crm_lead_handoffs (organization_id, rule_id, source_lead_id, target_lead_id) values ('${ORG}', '${RULE}', '${L(1)}', '${L(2)}')`)).toBe(0);
    expect(writeCountAs(ADMIN, `delete from public.crm_lead_handoffs where organization_id = '${ORG}'`)).toBe(0);
    expect(countAs(AG_A, `select count(*) from public.crm_lead_handoffs where source_lead_id = '${L(1)}'`)).toBe(1);
  });

  it("a função não é executável por anon, PUBLIC nem authenticated", () => {
    const a = "fn_handoff_lead(uuid,uuid,uuid,uuid,uuid,text,uuid)";
    expect(sql(`select has_function_privilege('anon', 'public.${a}', 'execute')::text || has_function_privilege('public', 'public.${a}', 'execute')::text || has_function_privilege('authenticated', 'public.${a}', 'execute')::text`)).toBe("falsefalsefalse");
  });
});

describe("0265 · o responsável sem acesso ao funil de destino não recebe o card (design 263 §6)", () => {
  const interruptor = (ligado: boolean) =>
    sql(`update public.organizations set settings = '{"visibility_mode":"all","unit_access":{"enabled":${ligado}}}'::jsonb where id = '${ORG}'`);
  const donoDe = (id: string) => sql(`select coalesce(owner_user_id::text, 'nulo') from public.crm_leads where id = '${id}'`);
  const avisos = () => Number(sql(`select count(*) from public.agent_inbox_items where organization_id = '${ORG}' and kind = 'handoff_without_owner'`));
  const passagem = (n: number, modo: string, dono = "null") => {
    sql(ganho(L(n), P_A, E_A, `'${AG_A}'`));
    return JSON.parse(passar(L(n), P_B, E_B, modo, dono)).target_lead_id as string;
  };

  afterAll(() => interruptor(false));

  it("desligado: 'mesmo responsável' mantém o dono, como antes, sem aviso", () => {
    interruptor(false);
    const antes = avisos();
    expect(donoDe(passagem(41, "same"))).toBe(AG_A);
    expect(avisos()).toBe(antes);
  });

  it("ligado e sem acesso: o card nasce sem dono e a gestão é avisada, uma vez só", () => {
    interruptor(true);
    const antes = avisos();
    const alvo = passagem(42, "same");
    expect(donoDe(alvo)).toBe("nulo");
    passar(L(42), P_B, E_B, "same");
    expect(avisos()).toBe(antes + 1);
  });

  it("ligado: pessoa fixa sem acesso também fica sem dono", () => {
    interruptor(true);
    expect(donoDe(passagem(43, "fixed", `'${AG_B}'`))).toBe("nulo");
  });

  it("ligado e COM acesso: o dono é mantido, sem aviso", () => {
    interruptor(true);
    sql(`insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values ('${ORG}', '${P_B}', '${AG_A}') on conflict do nothing`);
    const antes = avisos();
    expect(donoDe(passagem(44, "same"))).toBe(AG_A);
    expect(avisos()).toBe(antes);
  });

  it("o aviso é da gestão: o atendente não o lê, o admin lê", () => {
    const q = "select count(*) from public.agent_inbox_items where kind = 'handoff_without_owner'";
    expect(countAs(AG_A, q)).toBe(0);
    expect(countAs(ADMIN, q)).toBeGreaterThan(0);
  });
});
