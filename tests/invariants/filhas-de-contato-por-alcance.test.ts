import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql, writeCountAs } from "./gov-helpers";

/**
 * P1b DO PILOTO (migration 0273): tarefas, pedidos e capturas de webhook seguem o alcance; contato exige papel para escrever.
 * Casos citam os Ids de `docs/piloto/hierarquia-e-acesso.md` (N6, N7, N9, C3) e as divergências D-1, D-6 e D-11.
 *
 * DUAS organizações (a segunda prova que nada cruza tenant) e, na primeira, duas unidades (Conesul, Montanes), cada uma com um
 * departamento, um funil, um negócio e um contato. Dois gerentes (um por unidade), dois atendentes (um por funil), um leitor
 * (funil da Conesul) e um admin. Interruptor LIGADO nos casos de alcance; DESLIGADO onde se prova "como antes".
 *
 * Namespace `0273aaaa`: os arquivos rodam em paralelo no mesmo container.
 */
const ORG = "0273aaaa-0000-4000-8000-000000000001";
const ORG2 = "0273aaaa-0000-4000-8000-000000000002";
const U = (n: number) => `0273aaaa-1111-4000-8000-00000000000${n}`;
const ADMIN = U(1), GER_CON = U(2), GER_MON = U(3), AG_CON = U(4), AG_MON = U(5), VW_CON = U(6), ADMIN2 = U(7);
const UNIT_CON = "0273aaaa-6666-4000-8000-000000000001";
const UNIT_MON = "0273aaaa-6666-4000-8000-000000000002";
const D_CON = "0273aaaa-4444-4000-8000-000000000001";
const D_MON = "0273aaaa-4444-4000-8000-000000000002";
const P_CON = "0273aaaa-7777-4000-8000-000000000001";
const P_MON = "0273aaaa-7777-4000-8000-000000000002";
const S_CON = "0273aaaa-5555-4000-8000-000000000001";
const S_MON = "0273aaaa-5555-4000-8000-000000000002";
const LEAD_CON = "0273aaaa-8888-4000-8000-000000000001";
const LEAD_MON = "0273aaaa-8888-4000-8000-000000000002";
const C = (n: number) => `0273aaaa-2222-4000-8000-00000000000${n}`;
const C_CON = C(1), C_MON = C(2), C_ORFAO = C(3), C_ORG2 = C(4);
const T = (n: number) => `0273aaaa-9999-4000-8000-00000000000${n}`;
const T_LEAD_CON = T(1), T_LEAD_MON = T(2), T_CONTATO_MON = T(3), T_SOLTA_DO_AG_CON = T(4), T_SOLTA_DO_ADMIN = T(5), T_ORG2 = T(6);
const O = (n: number) => `0273aaaa-aaaa-4000-8000-00000000000${n}`;
const ORD_CON = O(1), ORD_MON = O(2), ORD_SEM_CONTATO = O(3), ORD_ORG2 = O(4);
const CAP_ORG = "0273aaaa-bbbb-4000-8000-000000000001";
const CAP_ORG2 = "0273aaaa-bbbb-4000-8000-000000000002";

const tarefas = (quem: string) => countAs(quem, `select count(*) from public.crm_tasks where id::text like '0273aaaa-9999%'`);
const tarefa = (quem: string, id: string) => countAs(quem, `select count(*) from public.crm_tasks where id = '${id}'`);
const pedidos = (quem: string) => countAs(quem, `select count(*) from public.orders where id::text like '0273aaaa-aaaa%'`);
const pedido = (quem: string, id: string) => countAs(quem, `select count(*) from public.orders where id = '${id}'`);
const capturas = (quem: string) => countAs(quem, `select count(*) from public.webhook_lead_captures where id::text like '0273aaaa-bbbb%'`);

function ligar(on: boolean): void {
  sql(on
    ? `update public.organizations set settings = jsonb_set(coalesce(settings,'{}'::jsonb), '{unit_access}', '{"enabled": true}'::jsonb) where id = '${ORG}'`
    : `update public.organizations set settings = coalesce(settings,'{}'::jsonb) - 'unit_access' where id = '${ORG}'`);
}

beforeAll(() => {
  const membros = [[ADMIN, ORG, "admin"], [GER_CON, ORG, "manager"], [GER_MON, ORG, "manager"], [AG_CON, ORG, "agent"],
    [AG_MON, ORG, "agent"], [VW_CON, ORG, "viewer"], [ADMIN2, ORG2, "admin"]] as const;
  sql(`
    insert into auth.users (id, email) values ${membros.map(([id], i) => `('${id}', 'fdc-${i}@invariant.test')`).join(", ")} on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'fdc-inv', 'Filhas', 'Filhas', '{"visibility_mode": "all"}'::jsonb),
      ('${ORG2}', 'fdc-inv-2', 'Filhas 2', 'Filhas 2', '{}'::jsonb) on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ${membros.map(([id, org, role]) => `('${id}', '${org}', '${role}', now())`).join(", ")} on conflict do nothing;
    insert into public.organization_units (id, organization_id, name) values ('${UNIT_CON}', '${ORG}', 'Conesul'), ('${UNIT_MON}', '${ORG}', 'Montanes') on conflict do nothing;
    insert into public.departments (id, organization_id, name, unit_id) values
      ('${D_CON}', '${ORG}', 'PI', '${UNIT_CON}'), ('${D_MON}', '${ORG}', 'Juridico', '${UNIT_MON}') on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug, department_id) values
      ('${P_CON}', '${ORG}', 'Funil PI', 'fdc-pi', '${D_CON}'), ('${P_MON}', '${ORG}', 'Funil Juridico', 'fdc-jur', '${D_MON}') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${S_CON}', '${ORG}', '${P_CON}', 'Novo', 'novo', 1), ('${S_MON}', '${ORG}', '${P_MON}', 'Novo', 'novo', 1) on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name) values
      ('${C_CON}', '${ORG}', 'Cliente Conesul'), ('${C_MON}', '${ORG}', 'Cliente Montanes'), ('${C_ORFAO}', '${ORG}', 'Cliente orfao'),
      ('${C_ORG2}', '${ORG2}', 'Cliente outra org') on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, contact_id, owner_user_id) values
      ('${LEAD_CON}', '${ORG}', '${P_CON}', '${S_CON}', 'Card PI', '${C_CON}', null),
      ('${LEAD_MON}', '${ORG}', '${P_MON}', '${S_MON}', 'Card Jur', '${C_MON}', null) on conflict do nothing;
    insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values
      ('${ORG}', '${P_CON}', '${AG_CON}'), ('${ORG}', '${P_CON}', '${VW_CON}'), ('${ORG}', '${P_MON}', '${AG_MON}') on conflict do nothing;
    insert into public.manager_units (organization_id, unit_id, user_id) values
      ('${ORG}', '${UNIT_CON}', '${GER_CON}'), ('${ORG}', '${UNIT_MON}', '${GER_MON}') on conflict do nothing;

    insert into public.crm_tasks (id, organization_id, title, lead_id, contact_id, created_by, assigned_to) values
      ('${T_LEAD_CON}', '${ORG}', 'Ligar PI', '${LEAD_CON}', null, '${ADMIN}', null),
      ('${T_LEAD_MON}', '${ORG}', 'Ligar Jur', '${LEAD_MON}', null, '${ADMIN}', null),
      ('${T_CONTATO_MON}', '${ORG}', 'Pedir doc Jur', null, '${C_MON}', '${ADMIN}', null),
      ('${T_SOLTA_DO_AG_CON}', '${ORG}', 'Revisar texto', null, null, '${AG_CON}', null),
      ('${T_SOLTA_DO_ADMIN}', '${ORG}', 'Rever tabela', null, null, '${ADMIN}', null),
      ('${T_ORG2}', '${ORG2}', 'Outra org', null, null, '${ADMIN2}', null) on conflict do nothing;

    insert into public.orders (id, organization_id, external_id, external_provider, contact_id, status, total_cents, ordered_at) values
      ('${ORD_CON}', '${ORG}', 'fdc-1', 'nuvemshop', '${C_CON}', 'paid', 1000, now()),
      ('${ORD_MON}', '${ORG}', 'fdc-2', 'nuvemshop', '${C_MON}', 'paid', 2000, now()),
      ('${ORD_SEM_CONTATO}', '${ORG}', 'fdc-3', 'nuvemshop', null, 'pending', 3000, now()),
      ('${ORD_ORG2}', '${ORG2}', 'fdc-4', 'nuvemshop', '${C_ORG2}', 'paid', 4000, now()) on conflict do nothing;

    insert into public.webhook_lead_captures (id, organization_id, source_name, outcome) values
      ('${CAP_ORG}', '${ORG}', 'Site', 'criado'), ('${CAP_ORG2}', '${ORG2}', 'Site', 'criado') on conflict do nothing;
  `);
});

describe("0273 · interruptor DESLIGADO = o comportamento de hoje", () => {
  beforeAll(() => ligar(false));

  it("D-1: todo membro da organização lê todas as tarefas dela (e nenhuma da outra)", () => {
    for (const quem of [ADMIN, GER_CON, GER_MON, AG_CON, AG_MON, VW_CON]) expect(tarefas(quem), `tarefas de ${quem}`).toBe(5);
    expect(tarefa(ADMIN2, T_ORG2)).toBe(1);
    expect(tarefa(ADMIN2, T_LEAD_CON)).toBe(0);
  });

  it("D-6: todo membro lê os pedidos da organização; o gerente continua lendo as capturas e o atendente não", () => {
    for (const quem of [ADMIN, GER_CON, GER_MON, AG_CON, AG_MON, VW_CON]) expect(pedidos(quem), `pedidos de ${quem}`).toBe(3);
    for (const quem of [ADMIN, GER_CON, GER_MON]) expect(capturas(quem), `capturas de ${quem}`).toBe(1);
    for (const quem of [AG_CON, AG_MON, VW_CON]) expect(capturas(quem), `capturas de ${quem}`).toBe(0);
  });
});

describe("0273 · interruptor LIGADO", () => {
  beforeAll(() => ligar(true));

  it("N-tarefa D-1: o atendente da Conesul lê a tarefa do negócio dele e NÃO a do negócio da Montanes nem a do contato da Montanes", () => {
    expect(tarefa(AG_CON, T_LEAD_CON)).toBe(1);
    expect(tarefa(AG_CON, T_LEAD_MON)).toBe(0);
    expect(tarefa(AG_CON, T_CONTATO_MON)).toBe(0);
  });

  it("D-1: o atendente da Montanes é o espelho (vê a da Montanes, não a da Conesul)", () => {
    expect(tarefa(AG_MON, T_LEAD_MON)).toBe(1);
    expect(tarefa(AG_MON, T_CONTATO_MON)).toBe(1);
    expect(tarefa(AG_MON, T_LEAD_CON)).toBe(0);
  });

  it("D-1: gerente só vê as tarefas da unidade dele; as sem vínculo, só o gerente, o admin e quem a criou/recebeu", () => {
    expect(tarefa(GER_CON, T_LEAD_CON)).toBe(1);
    expect(tarefa(GER_CON, T_LEAD_MON)).toBe(0);
    expect(tarefa(GER_MON, T_LEAD_CON)).toBe(0);
    expect(tarefa(GER_CON, T_SOLTA_DO_ADMIN)).toBe(1);
    expect(tarefa(AG_CON, T_SOLTA_DO_ADMIN)).toBe(0);
    expect(tarefa(AG_MON, T_SOLTA_DO_AG_CON)).toBe(0);
    expect(tarefa(AG_CON, T_SOLTA_DO_AG_CON), "quem criou sempre vê a própria").toBe(1);
  });

  it("D-1: o admin vê todas as da organização; o leitor da Conesul segue o funil liberado; nada cruza organização", () => {
    expect(tarefas(ADMIN)).toBe(5);
    expect(tarefa(VW_CON, T_LEAD_CON)).toBe(1);
    expect(tarefa(VW_CON, T_LEAD_MON)).toBe(0);
    expect(tarefa(ADMIN, T_ORG2)).toBe(0);
    expect(tarefa(ADMIN2, T_ORG2)).toBe(1);
    expect(tarefa(ADMIN2, T_LEAD_CON)).toBe(0);
  });

  it("D-1 (escrita): não dá para editar nem apagar tarefa que não se vê, nem pendurar tarefa em negócio alheio", () => {
    expect(writeCountAs(AG_CON, `update public.crm_tasks set title = 'x' where id = '${T_LEAD_MON}'`)).toBe(0);
    expect(writeCountAs(AG_CON, `delete from public.crm_tasks where id = '${T_LEAD_MON}'`)).toBe(0);
    expect(writeCountAs(AG_CON, `update public.crm_tasks set title = 'minha' where id = '${T_LEAD_CON}'`)).toBe(1);
    expect(writeCountAs(
      AG_CON,
      `insert into public.crm_tasks (organization_id, title, lead_id, created_by) values ('${ORG}', 'invasora', '${LEAD_MON}', '${AG_CON}')`,
    )).toBe(0);
    expect(writeCountAs(
      AG_CON,
      `insert into public.crm_tasks (organization_id, title, lead_id, created_by) values ('${ORG}', 'legitima', '${LEAD_CON}', '${AG_CON}')`,
    )).toBe(1);
    expect(writeCountAs(
      VW_CON,
      `insert into public.crm_tasks (organization_id, title, lead_id, created_by) values ('${ORG}', 'leitor', '${LEAD_CON}', '${VW_CON}')`,
    )).toBe(0);
  });

  it("N9 · D-6: o pedido segue o contato (atendente só o da unidade dele); sem contato, só gerente e admin", () => {
    expect(pedido(AG_CON, ORD_CON)).toBe(1);
    expect(pedido(AG_CON, ORD_MON)).toBe(0);
    expect(pedido(AG_MON, ORD_MON)).toBe(1);
    expect(pedido(AG_MON, ORD_CON)).toBe(0);
    expect(pedido(AG_CON, ORD_SEM_CONTATO)).toBe(0);
    expect(pedido(GER_CON, ORD_SEM_CONTATO)).toBe(1);
    expect(pedido(GER_CON, ORD_MON)).toBe(0);
    expect(pedidos(ADMIN)).toBe(3);
    expect(pedido(ADMIN, ORD_ORG2)).toBe(0);
    expect(pedido(ADMIN2, ORD_ORG2)).toBe(1);
  });

  it("N9 · D-6 (escrita): ninguém altera pedido que não vê", () => {
    expect(writeCountAs(AG_CON, `update public.orders set tracking_code = 'x' where id = '${ORD_MON}'`)).toBe(0);
    expect(writeCountAs(AG_CON, `update public.orders set tracking_code = 'x' where id = '${ORD_CON}'`)).toBe(1);
  });

  it("N9 · D-6: capturas de webhook só para o admin (gerente e atendente não leem); outra organização nunca", () => {
    expect(capturas(ADMIN)).toBe(1);
    for (const quem of [GER_CON, GER_MON, AG_CON, AG_MON, VW_CON]) expect(capturas(quem), `capturas de ${quem}`).toBe(0);
    expect(countAs(ADMIN, `select count(*) from public.webhook_lead_captures where id = '${CAP_ORG2}'`)).toBe(0);
  });
});

describe("0273 · D-11 · contato: escrever exige papel >= atendente, com o interruptor em qualquer posição", () => {
  for (const ligado of [false, true]) {
    it(`N6 (interruptor ${ligado ? "ligado" : "desligado"}): o leitor não cria nem edita contato; o atendente cria e edita`, () => {
      ligar(ligado);
      const novo = (n: number) => `0273aaaa-2222-4000-8000-0000000001${ligado ? 1 : 0}${n}`;
      expect(writeCountAs(
        VW_CON,
        `insert into public.contacts (id, organization_id, display_name, created_by_user_id) values ('${novo(1)}', '${ORG}', 'do leitor', '${VW_CON}')`,
      )).toBe(0);
      expect(writeCountAs(
        AG_CON,
        `insert into public.contacts (id, organization_id, display_name, created_by_user_id) values ('${novo(2)}', '${ORG}', 'do atendente', '${AG_CON}')`,
      )).toBe(1);
      // N7: o leitor enxerga o contato do funil liberado, mas não o edita.
      expect(writeCountAs(VW_CON, `update public.contacts set display_name = 'x' where id = '${C_CON}'`)).toBe(0);
      expect(writeCountAs(AG_CON, `update public.contacts set display_name = 'Cliente Conesul' where id = '${C_CON}'`)).toBe(1);
    });
  }
});
