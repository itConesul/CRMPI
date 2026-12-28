import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * T4b da #67, PR 2 (CA-4): o que o teste de duas equipes não semeia. `docs/specs/sdd/67-t4b-regra-de-setor-no-banco/`.
 *
 * As linhas são semeadas com `session_replication_role = replica` (sem FK nem gatilho): o que está sob prova é a
 * POLÍTICA de leitura e escrita, não a montagem dos pais (fluxo, agente, versão do acervo).
 */
const id = (grupo: string, n: number) => `4b500000-${grupo}-4000-8000-${String(n).padStart(12, "0")}`;
const ORG = id("0000", 1);
const SETOR_A = id("5555", 1);
const SETOR_B = id("5555", 2);
const [AGENTE_A, AGENTE_B, GESTOR] = [id("1111", 1), id("1111", 2), id("1111", 3)] as const;
const CONVERSA_A = id("3333", 1);
const CONVERSA_LIVRE = id("3333", 2);
const CONTATO_A = id("4444", 1);
const CONTATO_LIVRE = id("4444", 2);
const LEAD_A = id("6666", 1);

const linha = (n: number) => id("7777", n);

function como(userId: string, consulta: string): string {
  const out = sql(`set role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);
    ${consulta}`);
  return out.split("\n").pop() ?? "";
}
const ve = (userId: string, tabela: string, onde: string): boolean =>
  como(userId, `select count(*) from public.${tabela} where ${onde};`) !== "0";

const aviso = (n: number, kind: string, refKind: string, conversa: string | null, ref = "gen_random_uuid()") =>
  `insert into public.agent_inbox_items (id, organization_id, kind, title, ref_kind, ref_id, conversation_id)
   values ('${linha(n)}', '${ORG}', '${kind}', 't', '${refKind}', ${ref}, ${conversa ? `'${conversa}'` : "null"});`;

const atividade = (n: number, tipo: string, conversa: string | null, origem = "null") =>
  `insert into public.crm_lead_activities (id, organization_id, lead_id, source_module, type, conversation_id, source_id, actor_kind)
   values ('${linha(n)}', '${ORG}', '${id("6666", 2)}', 'crm', '${tipo}', ${conversa ? `'${conversa}'` : "null"}, ${origem}, 'system');`;

const trecho = (n: number, fonte: string) =>
  `insert into public.ai_chunks (id, organization_id, knowledge_source_id, kb_version_id, position, content, content_hash, token_count, embedding)
   values ('${linha(n)}', '${ORG}', '${fonte}', gen_random_uuid(), 1, 'x', '${n}', 1, array_fill(0.1::real, array[1536])::vector);`;

const compromisso = (n: number, conversa: string | null, dono = "null") =>
  `insert into public.calendar_appointments (id, organization_id, title, starts_at, ends_at, conversation_id, owner_user_id, contact_id)
   values ('${linha(n)}', '${ORG}', 't', now() + interval '${n} hours', now() + interval '${n} hours 30 minutes', ${conversa ? `'${conversa}'` : "null"}, ${dono}, ${conversa === CONVERSA_A ? `'${CONTATO_A}'` : conversa ? `'${CONTATO_LIVRE}'` : "null"});`;

beforeAll(() => {
  const FONTE_CONVERSAS = id("8888", 1);
  const FONTE_DOC = id("8888", 2);
  sql(`
    set session_replication_role = replica;
    insert into auth.users (id, email) values
      ('${AGENTE_A}', 'seg-a@invariant.test'), ('${AGENTE_B}', 'seg-b@invariant.test'), ('${GESTOR}', 'seg-g@invariant.test')
      on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings)
      values ('${ORG}', 'tabelas-seguem', 'Seg Inv', 'Seg',
              '{"visibility_mode":"own_and_unassigned","department_isolation":{"enabled":true}}'::jsonb) on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${AGENTE_A}', '${ORG}', 'agent', now()), ('${AGENTE_B}', '${ORG}', 'agent', now()), ('${GESTOR}', '${ORG}', 'manager', now())
      on conflict do nothing;
    insert into public.departments (id, organization_id, name) values ('${SETOR_A}', '${ORG}', 'A'), ('${SETOR_B}', '${ORG}', 'B');
    insert into public.department_members (organization_id, department_id, user_id) values
      ('${ORG}', '${SETOR_A}', '${AGENTE_A}'), ('${ORG}', '${SETOR_B}', '${AGENTE_B}');
    insert into public.contacts (id, organization_id, display_name) values ('${CONTATO_A}', '${ORG}', 'a'), ('${CONTATO_LIVRE}', '${ORG}', 'l');
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, department_id) values
      ('${CONVERSA_A}', '${ORG}', '${CONTATO_A}', gen_random_uuid(), 'open', '${SETOR_A}'),
      ('${CONVERSA_LIVRE}', '${ORG}', '${CONTATO_LIVRE}', gen_random_uuid(), 'open', null);
    -- LEAD_A é de CONTATO_A e do agente A; o outro lead não tem dono (os dois agentes o veem).
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, contact_id, owner_user_id, owner_kind) values
      ('${LEAD_A}', '${ORG}', gen_random_uuid(), gen_random_uuid(), 'a', '${CONTATO_A}', '${AGENTE_A}', 'user'),
      ('${id("6666", 2)}', '${ORG}', gen_random_uuid(), gen_random_uuid(), 'sem dono', null, null, null);

    insert into public.followup_enrollments (id, organization_id, pointer_id, version_id, contact_id, current_node_id, status, conversation_id) values
      ('${linha(1)}', '${ORG}', gen_random_uuid(), gen_random_uuid(), '${CONTATO_A}', 'n', 'completed', '${CONVERSA_A}'),
      ('${linha(2)}', '${ORG}', gen_random_uuid(), gen_random_uuid(), '${CONTATO_LIVRE}', 'n', 'completed', null);
    insert into public.ai_agent_runs (id, organization_id, agent_id, agent_version_id, conversation_id) values
      ('${linha(3)}', '${ORG}', gen_random_uuid(), gen_random_uuid(), '${CONVERSA_A}'),
      ('${linha(4)}', '${ORG}', gen_random_uuid(), gen_random_uuid(), null);
    ${compromisso(5, null)}
    ${compromisso(6, CONVERSA_A, `'${AGENTE_B}'`)}
    ${compromisso(7, CONVERSA_LIVRE, `'${AGENTE_B}'`)}
    ${aviso(10, "routing_unassigned", "conversation", CONVERSA_A)}
    ${aviso(11, "handoff", "contact", null)}
    ${aviso(12, "qr_rescan", "channel_session", null)}
    ${aviso(13, "appointment_outcome_required", "appointment", null, `'${linha(6)}'`)}
    ${atividade(20, "handoff_triggered", CONVERSA_A)}
    ${atividade(21, "ai_turn", null)}
    ${atividade(22, "followup_scheduled", null, `'${LEAD_A}'`)}
    ${atividade(23, "stage_changed", null)}
    insert into public.ai_knowledge_sources (id, organization_id, source_type, name) values
      ('${FONTE_CONVERSAS}', '${ORG}', 'conversas', 'c'), ('${FONTE_DOC}', '${ORG}', 'documento', 'd');
    ${trecho(30, FONTE_CONVERSAS)}
    ${trecho(31, FONTE_DOC)}
    insert into public.crm_lead_reactivations (id, lead_id, organization_id, expires_at) values
      ('${linha(40)}', '${LEAD_A}', '${ORG}', now() + interval '1 day');
    insert into public.lead_notes (id, organization_id, contact_id, headline, body) values
      ('${linha(50)}', '${ORG}', '${CONTATO_A}', 'h', 'b'), ('${linha(51)}', '${ORG}', '${CONTATO_LIVRE}', 'h', 'b');
    insert into public.lead_state (organization_id, contact_id) values ('${ORG}', '${CONTATO_A}'), ('${ORG}', '${CONTATO_LIVRE}');
  `);
});

const por = (n: number) => `id = '${linha(n)}'`;
/** `[rótulo, tabela, filtro, agente A vê, agente B vê, gestor vê]` */
const CASOS: Array<[string, string, string, boolean, boolean, boolean]> = [
  ["follow-up da conversa do setor A", "followup_enrollments", por(1), true, false, true],
  ["follow-up criado à mão (sem conversa): como hoje", "followup_enrollments", por(2), true, true, true],
  ["execução do agente na conversa A", "ai_agent_runs", por(3), true, false, true],
  ["execução sem conversa: só manager+", "ai_agent_runs", por(4), false, false, true],
  // Era "como hoje" (Q-2). Decisão do dono de 2026-12-26 (0287): segue o departamento de quem criou ou recebeu; este não é de
  // ninguém dos dois setores. O caso positivo vive em tarefa-e-agenda-seguem-o-departamento.test.ts.
  ["compromisso criado à mão, sem ninguém do setor: só manager+", "calendar_appointments", por(5), false, false, true],
  ["aviso de conversa do setor A", "agent_inbox_items", por(10), true, false, true],
  ["handoff por contato, sem conversa: só manager+", "agent_inbox_items", por(11), false, false, true],
  ["aviso da organização: como hoje", "agent_inbox_items", por(12), true, true, true],
  ["aviso de compromisso segue o compromisso", "agent_inbox_items", por(13), true, false, true],
  ["atividade conversacional da conversa A", "crm_lead_activities", por(20), true, false, true],
  ["atividade conversacional sem origem: só manager+", "crm_lead_activities", por(21), false, false, true],
  ["follow-up do CRM (com source_id): regra do lead", "crm_lead_activities", por(22), true, true, true],
  ["atividade que não é de conversa: como hoje", "crm_lead_activities", por(23), true, true, true],
  ["trecho de acervo vindo de conversa: só manager+", "ai_chunks", por(30), false, false, true],
  ["trecho de documento: como hoje", "ai_chunks", por(31), true, true, true],
  ["reativação segue o lead", "crm_lead_reactivations", por(40), true, false, true],
  ["nota do contato cujo lead é do agente A", "lead_notes", por(50), true, false, true],
  ["nota de contato sem lead: como hoje", "lead_notes", por(51), true, true, true],
  ["estado do contato cujo lead é do agente A", "lead_state", `contact_id = '${CONTATO_A}'`, true, false, true],
  ["estado de contato sem lead: como hoje", "lead_state", `contact_id = '${CONTATO_LIVRE}'`, true, true, true],
];

describe("CA-4 · cada tabela segue a conversa ou o lead", () => {
  it.each(CASOS)("%s", (_rotulo, tabela, onde, a, b, g) => {
    expect([ve(AGENTE_A, tabela, onde), ve(AGENTE_B, tabela, onde), ve(GESTOR, tabela, onde)]).toEqual([a, b, g]);
  });
});

describe("CA-3 · escrita fora do alcance", () => {
  it("o agente B não altera o compromisso da conversa A; o A altera", () => {
    const mudar = (quem: string) =>
      como(quem, `with w as (update public.calendar_appointments set title = 'x' where ${por(6)} returning 1) select count(*) from w;`);
    expect(mudar(AGENTE_B)).toBe("0");
    expect(mudar(AGENTE_A)).toBe("1");
  });

  it("a atividade de conversa é gravada mesmo por quem deixou de a ver (a regra da linha do tempo é só de leitura)", () => {
    expect(() => como(AGENTE_B, atividade(60, "conversation_transferred", CONVERSA_A))).not.toThrow();
  });
});

describe("fn_google_resolve confere a conversa (decisão de 2026-12-05)", () => {
  const resolver = (n: number) => `select public.fn_google_resolve('${ORG}', '${linha(n)}', 'x', 'x', 'x', 'retry');`;

  it("o dono do compromisso que não vê a conversa é recusado", () => {
    expect(() => como(AGENTE_B, resolver(6))).toThrow(/google_resolution_forbidden/);
  });

  it("controle: vendo a conversa, passa da conferência e para na revisão", () => {
    expect(() => como(AGENTE_B, resolver(7))).toThrow(/google_stale/);
  });
});

describe("horário ocupado conta mesmo o compromisso que não se vê (fn_agenda_ocupacao)", () => {
  const ocupados = (quem: string) =>
    como(
      quem,
      `select count(*) from public.fn_agenda_ocupacao('${ORG}', '${AGENTE_B}', now() + interval '6 hours', now() + interval '6 hours 30 minutes');`,
    );

  it("o agente B não vê o compromisso da conversa A, mas o horário dele conta como ocupado", () => {
    expect(ve(AGENTE_B, "calendar_appointments", por(6))).toBe(false);
    expect(ocupados(AGENTE_B)).toBe("1");
  });

  it("quem não é da organização não recebe nada", () => {
    expect(ocupados("4b500000-1111-4000-8000-0000000000ff")).toBe("0");
  });
});
