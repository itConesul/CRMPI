import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql, writeCountAs } from "./gov-helpers";

/**
 * P1b DO PILOTO (migration 0274): tarefa, pedido e captura de webhook seguem o alcance; contato só é escrito por quem tem papel
 * (docs/piloto/hierarquia-e-acesso.md, D-1, D-6 e D-11).
 *
 * Fixture: duas unidades (A e B), um gerente por unidade, um atendente por unidade, um leitor com acesso ao funil de A.
 *  OFF — todo membro vê toda tarefa e todo pedido, o gerente lê as capturas (como hoje).
 *  ON  — a tarefa segue o negócio, o contato ou, sem nenhum dos dois, quem criou/recebeu e o gerente da UNIDADE deles
 *        (gerente de OUTRA unidade não vê); o pedido herda o contato; a captura é só do admin.
 *  D-11 (nas duas posições do interruptor) — leitor não cria nem edita contato no banco.
 * Namespace `0273aaaa`.
 */
const ORG = "0273aaaa-0000-4000-8000-000000000001";
const U = (n: number) => `0273aaaa-1111-4000-8000-00000000000${n}`;
const ADMIN = U(1), GER_A = U(2), GER_B = U(3), AG_A = U(4), AG_B = U(5), LEITOR = U(6), SEM_UNIDADE = U(7);
const UNIT_A = "0273aaaa-6666-4000-8000-000000000001";
const UNIT_B = "0273aaaa-6666-4000-8000-000000000002";
const D_A = "0273aaaa-4444-4000-8000-000000000001";
const D_B = "0273aaaa-4444-4000-8000-000000000002";
const P_A = "0273aaaa-7777-4000-8000-000000000001";
const P_B = "0273aaaa-7777-4000-8000-000000000002";
const S_A = "0273aaaa-5555-4000-8000-000000000001";
const S_B = "0273aaaa-5555-4000-8000-000000000002";
const C_A = "0273aaaa-2222-4000-8000-000000000001";
const C_B = "0273aaaa-2222-4000-8000-000000000002";
const L_A = "0273aaaa-8888-4000-8000-000000000001";
const L_B = "0273aaaa-8888-4000-8000-000000000002";
const T = (n: number) => `0273aaaa-9999-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const T_LEAD_A = T(1), T_LEAD_B = T(2), T_CONTATO_A = T(3), T_CONTATO_B = T(4);
const T_SOLTA_A = T(5), T_SOLTA_B = T(6), T_SOLTA_SEM_UNIDADE = T(7), T_PROPRIA_LEAD_B = T(8), T_RECEBIDA_LEAD_B = T(9);
const O = (n: number) => `0273aaaa-aaaa-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const O_A = O(1), O_B = O(2), O_SEM_CONTATO = O(3);

const tarefa = (quem: string, id: string) => countAs(quem, `select count(*) from public.crm_tasks where id = '${id}'`);
const tarefas = (quem: string) => countAs(quem, `select count(*) from public.crm_tasks where organization_id = '${ORG}'`);
const pedido = (quem: string, id: string) => countAs(quem, `select count(*) from public.orders where id = '${id}'`);
const pedidos = (quem: string) => countAs(quem, `select count(*) from public.orders where organization_id = '${ORG}'`);
const capturas = (quem: string) =>
  countAs(quem, `select count(*) from public.webhook_lead_captures where organization_id = '${ORG}'`);

function ligar(on: boolean): void {
  sql(
    on
      ? `update public.organizations set settings = jsonb_set(coalesce(settings,'{}'::jsonb), '{unit_access}', '{"enabled": true}'::jsonb) where id = '${ORG}'`
      : `update public.organizations set settings = coalesce(settings,'{}'::jsonb) - 'unit_access' where id = '${ORG}'`,
  );
}

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${ADMIN}', 'p1b-0@invariant.test'), ('${GER_A}', 'p1b-1@invariant.test'),
      ('${GER_B}', 'p1b-2@invariant.test'), ('${AG_A}', 'p1b-3@invariant.test'), ('${AG_B}', 'p1b-4@invariant.test'),
      ('${LEITOR}', 'p1b-5@invariant.test'), ('${SEM_UNIDADE}', 'p1b-6@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'p1b-inv', 'P1b', 'P1b', '{"visibility_mode": "all"}'::jsonb) on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${GER_A}', '${ORG}', 'manager', now()), ('${GER_B}', '${ORG}', 'manager', now()),
      ('${AG_A}', '${ORG}', 'agent', now()), ('${AG_B}', '${ORG}', 'agent', now()), ('${LEITOR}', '${ORG}', 'viewer', now()),
      ('${SEM_UNIDADE}', '${ORG}', 'agent', now()) on conflict do nothing;
    insert into public.organization_units (id, organization_id, name) values ('${UNIT_A}', '${ORG}', 'A'), ('${UNIT_B}', '${ORG}', 'B') on conflict do nothing;
    insert into public.departments (id, organization_id, name, unit_id) values ('${D_A}', '${ORG}', 'DA', '${UNIT_A}'), ('${D_B}', '${ORG}', 'DB', '${UNIT_B}') on conflict do nothing;
    insert into public.department_members (organization_id, department_id, user_id) values
      ('${ORG}', '${D_A}', '${AG_A}'), ('${ORG}', '${D_B}', '${AG_B}') on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug, department_id) values
      ('${P_A}', '${ORG}', 'F A', 'p1b-a', '${D_A}'), ('${P_B}', '${ORG}', 'F B', 'p1b-b', '${D_B}') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${S_A}', '${ORG}', '${P_A}', 'Novo', 'novo', 1), ('${S_B}', '${ORG}', '${P_B}', 'Novo', 'novo', 1) on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name) values
      ('${C_A}', '${ORG}', 'P1B-contato-a'), ('${C_B}', '${ORG}', 'P1B-contato-b') on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, contact_id) values
      ('${L_A}', '${ORG}', '${P_A}', '${S_A}', 'la', '${C_A}'), ('${L_B}', '${ORG}', '${P_B}', '${S_B}', 'lb', '${C_B}') on conflict do nothing;
    insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values
      ('${ORG}', '${P_A}', '${AG_A}'), ('${ORG}', '${P_B}', '${AG_B}'), ('${ORG}', '${P_A}', '${LEITOR}') on conflict do nothing;
    insert into public.manager_units (organization_id, unit_id, user_id) values
      ('${ORG}', '${UNIT_A}', '${GER_A}'), ('${ORG}', '${UNIT_B}', '${GER_B}') on conflict do nothing;
    insert into public.crm_tasks (id, organization_id, title, lead_id, contact_id, assigned_to, created_by) values
      ('${T_LEAD_A}', '${ORG}', 't-lead-a', '${L_A}', null, null, '${AG_A}'),
      ('${T_LEAD_B}', '${ORG}', 't-lead-b', '${L_B}', null, null, '${AG_B}'),
      ('${T_CONTATO_A}', '${ORG}', 't-contato-a', null, '${C_A}', null, '${AG_A}'),
      ('${T_CONTATO_B}', '${ORG}', 't-contato-b', null, '${C_B}', null, '${AG_B}'),
      ('${T_SOLTA_A}', '${ORG}', 't-solta-a', null, null, '${AG_A}', '${AG_A}'),
      ('${T_SOLTA_B}', '${ORG}', 't-solta-b', null, null, '${AG_B}', '${AG_B}'),
      ('${T_SOLTA_SEM_UNIDADE}', '${ORG}', 't-solta-sem-unidade', null, null, '${SEM_UNIDADE}', '${SEM_UNIDADE}'),
      ('${T_PROPRIA_LEAD_B}', '${ORG}', 't-propria-lead-b', '${L_B}', null, null, '${AG_A}'),
      ('${T_RECEBIDA_LEAD_B}', '${ORG}', 't-recebida-lead-b', '${L_B}', null, '${AG_A}', '${AG_B}') on conflict do nothing;
    insert into public.orders (id, organization_id, external_id, external_provider, contact_id, status, total_cents, ordered_at) values
      ('${O_A}', '${ORG}', 'p1b-o-a', 'nuvemshop', '${C_A}', 'paid', 100, now()),
      ('${O_B}', '${ORG}', 'p1b-o-b', 'nuvemshop', '${C_B}', 'paid', 100, now()),
      ('${O_SEM_CONTATO}', '${ORG}', 'p1b-o-sem', 'nuvemshop', null, 'paid', 100, now()) on conflict do nothing;
    insert into public.webhook_lead_captures (organization_id, source_name, outcome) values ('${ORG}', 'p1b', 'criado');
  `);
});

describe("0274 · DESLIGADO = como hoje", () => {
  it("todo membro vê toda tarefa e todo pedido; o gerente lê as capturas, o atendente não", () => {
    for (const quem of [ADMIN, GER_A, GER_B, AG_A, AG_B, LEITOR]) {
      expect(tarefas(quem), `tarefas de ${quem}`).toBe(9);
      expect(pedidos(quem), `pedidos de ${quem}`).toBe(3);
    }
    expect(capturas(GER_A)).toBe(1);
    expect(capturas(AG_A)).toBe(0);
  });
});

describe("0274 · D-1 tarefas, LIGADO", () => {
  beforeAll(() => ligar(true));

  it("o admin vê todas", () => expect(tarefas(ADMIN)).toBe(9));

  it("tarefa de NEGÓCIO segue o funil: o atendente de A vê a do negócio de A e NÃO a do negócio de B", () => {
    expect(tarefa(AG_A, T_LEAD_A)).toBe(1);
    expect(tarefa(AG_A, T_LEAD_B)).toBe(0);
    expect(tarefa(AG_B, T_LEAD_B)).toBe(1);
    expect(tarefa(AG_B, T_LEAD_A)).toBe(0);
  });

  it("tarefa só de CONTATO segue o contato", () => {
    expect(tarefa(AG_A, T_CONTATO_A)).toBe(1);
    expect(tarefa(AG_A, T_CONTATO_B)).toBe(0);
  });

  it("quem CRIOU e quem RECEBEU veem a tarefa mesmo com o negócio fora do alcance", () => {
    expect(tarefa(AG_A, T_PROPRIA_LEAD_B)).toBe(1); // criou
    expect(tarefa(AG_A, T_RECEBIDA_LEAD_B)).toBe(1); // recebeu
    expect(tarefa(AG_B, T_PROPRIA_LEAD_B)).toBe(1); // o negócio é do funil dele
  });

  it("tarefa SEM negócio nem contato: criador/responsável e o gerente da UNIDADE deles; o gerente de OUTRA unidade NÃO vê", () => {
    expect(tarefa(AG_A, T_SOLTA_A)).toBe(1);
    expect(tarefa(GER_A, T_SOLTA_A)).toBe(1);
    expect(tarefa(GER_B, T_SOLTA_A)).toBe(0); // gerente de outra unidade
    expect(tarefa(GER_B, T_SOLTA_B)).toBe(1);
    expect(tarefa(GER_A, T_SOLTA_B)).toBe(0);
    expect(tarefa(AG_A, T_SOLTA_B)).toBe(0); // atendente alheio
    expect(tarefa(LEITOR, T_SOLTA_A)).toBe(0);
  });

  it("criada por quem está em unidade nenhuma: só ela e o admin (nenhum gerente)", () => {
    expect(tarefa(SEM_UNIDADE, T_SOLTA_SEM_UNIDADE)).toBe(1);
    expect(tarefa(ADMIN, T_SOLTA_SEM_UNIDADE)).toBe(1);
    expect(tarefa(GER_A, T_SOLTA_SEM_UNIDADE)).toBe(0);
    expect(tarefa(GER_B, T_SOLTA_SEM_UNIDADE)).toBe(0);
  });

  it("o gerente vê as tarefas dos negócios que alcança e nada além", () => {
    expect(tarefa(GER_A, T_LEAD_A)).toBe(1);
    expect(tarefa(GER_A, T_CONTATO_A)).toBe(1);
    expect(tarefa(GER_A, T_LEAD_B)).toBe(0);
    expect(tarefa(GER_A, T_CONTATO_B)).toBe(0);
  });

  it("a policy `FOR ALL` antiga não vale mais: o total que o atendente lê é só o dele (a de ESCRITA não vaza SELECT)", () => {
    // AG_A: T_LEAD_A, T_CONTATO_A, T_SOLTA_A, T_PROPRIA_LEAD_B, T_RECEBIDA_LEAD_B
    expect(tarefas(AG_A)).toBe(5);
    expect(tarefas(LEITOR)).toBe(2); // T_LEAD_A e T_CONTATO_A: o leitor vê todo o funil liberado a ele
  });

  it("não se atualiza nem se apaga a tarefa que não se vê; a que se vê, sim", () => {
    expect(writeCountAs(AG_A, `update public.crm_tasks set description = 'x' where id = '${T_LEAD_B}'`)).toBe(0);
    expect(writeCountAs(AG_A, `delete from public.crm_tasks where id = '${T_SOLTA_B}'`)).toBe(0);
    expect(writeCountAs(AG_A, `update public.crm_tasks set description = 'x' where id = '${T_LEAD_A}'`)).toBe(1);
  });

  it("o leitor não escreve tarefa", () => {
    expect(writeCountAs(LEITOR, `update public.crm_tasks set description = 'x' where id = '${T_LEAD_A}'`)).toBe(0);
    expect(
      writeCountAs(LEITOR, `insert into public.crm_tasks (organization_id, title, created_by) values ('${ORG}', 'novo', '${LEITOR}')`),
    ).toBe(0);
  });

  it("não se pendura tarefa em negócio nem contato FORA do alcance (o vínculo gravado tem de ser visível a quem grava)", () => {
    const ins = (quem: string, col: string, alvo: string) =>
      writeCountAs(quem, `insert into public.crm_tasks (organization_id, title, ${col}, created_by) values ('${ORG}', 'vinculo', '${alvo}', '${quem}')`);
    expect(ins(AG_A, "lead_id", L_B), "negócio de outra unidade").toBe(0);
    expect(ins(AG_A, "contact_id", C_B), "contato de outra unidade").toBe(0);
    expect(ins(AG_A, "lead_id", L_A), "negócio do próprio alcance").toBe(1);
    expect(ins(AG_A, "contact_id", C_A), "contato do próprio alcance").toBe(1);
    // trocar o vínculo de uma tarefa que se vê para um negócio fora do alcance também é recusado
    expect(writeCountAs(AG_A, `update public.crm_tasks set lead_id = '${L_B}' where id = '${T_LEAD_A}'`)).toBe(0);
  });

  it("o atendente cria tarefa e o INSERT … RETURNING a devolve (criador vê a própria)", () => {
    const out = sql(`
      set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${AG_B}"}', false);
      with w as (insert into public.crm_tasks (organization_id, title, created_by) values ('${ORG}', 'p1b-nova', '${AG_B}') returning id)
      select count(*) from w;
    `);
    expect(out.trim().split("\n").pop()).toBe("1");
  });
});

describe("0274 · D-6 pedidos e capturas, LIGADO", () => {
  beforeAll(() => ligar(true));

  it("o pedido herda o contato: quem vê o contato A vê o pedido de A, não o de B", () => {
    expect(pedido(AG_A, O_A)).toBe(1);
    expect(pedido(AG_A, O_B)).toBe(0);
    expect(pedido(AG_B, O_B)).toBe(1);
    expect(pedido(AG_B, O_A)).toBe(0);
  });

  it("pedido sem contato (sem unidade, funil nem criador): só o admin; o gerente de QUALQUER unidade não vê", () => {
    expect(pedido(ADMIN, O_SEM_CONTATO)).toBe(1);
    expect(pedido(GER_A, O_SEM_CONTATO)).toBe(0);
    expect(pedido(GER_B, O_SEM_CONTATO)).toBe(0);
    expect(pedido(AG_A, O_SEM_CONTATO)).toBe(0);
    expect(pedido(LEITOR, O_SEM_CONTATO)).toBe(0);
  });

  it("o gerente de A não lê o pedido do contato de B; o admin lê todos", () => {
    expect(pedido(GER_A, O_B)).toBe(0);
    expect(pedidos(ADMIN)).toBe(3);
  });

  it("a policy `FOR ALL` de pedidos não vaza SELECT: o atendente lê só o pedido do contato dele", () => {
    expect(pedidos(AG_A)).toBe(1);
  });

  it("não se atualiza o pedido que não se vê", () => {
    expect(writeCountAs(AG_A, `update public.orders set status = 'cancelled' where id = '${O_B}'`)).toBe(0);
    expect(writeCountAs(AG_A, `update public.orders set status = 'cancelled' where id = '${O_A}'`)).toBe(1);
  });

  it("captura de webhook: só o admin; o gerente (de qualquer unidade) não", () => {
    expect(capturas(ADMIN)).toBe(1);
    expect(capturas(GER_A)).toBe(0);
    expect(capturas(GER_B)).toBe(0);
    expect(capturas(AG_A)).toBe(0);
  });
});

describe("0274 · D-11 contato só é escrito por quem tem papel (interruptor desligado E ligado)", () => {
  for (const ligado of [false, true]) {
    describe(ligado ? "LIGADO" : "DESLIGADO", () => {
      beforeAll(() => ligar(ligado));

      it("o leitor NÃO cria contato", () => {
        expect(
          writeCountAs(LEITOR, `insert into public.contacts (organization_id, display_name, created_by_user_id) values ('${ORG}', 'P1B-leitor', '${LEITOR}')`),
        ).toBe(0);
      });

      it("o leitor NÃO edita contato que enxerga", () => {
        expect(writeCountAs(LEITOR, `update public.contacts set display_name = 'P1B-contato-a' where id = '${C_A}'`)).toBe(0);
      });

      it("o atendente cria e edita o contato que vê; o admin e o gerente também", () => {
        expect(
          writeCountAs(AG_A, `insert into public.contacts (organization_id, display_name, created_by_user_id) values ('${ORG}', 'P1B-agente-${ligado}', '${AG_A}')`),
        ).toBe(1);
        expect(writeCountAs(AG_A, `update public.contacts set display_name = 'P1B-contato-a' where id = '${C_A}'`)).toBe(1);
        expect(writeCountAs(ADMIN, `update public.contacts set display_name = 'P1B-contato-a' where id = '${C_A}'`)).toBe(1);
        expect(writeCountAs(GER_A, `update public.contacts set display_name = 'P1B-contato-a' where id = '${C_A}'`)).toBe(1);
      });

      // Quem grava contato SEM sessão de usuário (e portanto sem papel): o client admin (`createAdminClient`, service_role) da
      // ingestão do WhatsApp (zernio/waha/meta), da captura de webhook, do MCP/agente e dos crons; o pool `pg` do agent-engine
      // (dono da tabela); e a RPC `fn_upsert_wa_contact` (definer). Nenhum depende do papel da sessão.
      it("service_role INSERT e UPDATE (client admin: ingestão, captura de webhook, MCP, followup, crons) seguem gravando", () => {
        const ins = sql(`
          set role service_role;
          with w as (insert into public.contacts (organization_id, display_name) values ('${ORG}', 'P1B-ingestao-${ligado}') returning id)
          select count(*) from w;
        `);
        expect(ins.trim().split("\n").pop()).toBe("1");
        const upd = sql(`
          set role service_role;
          with w as (update public.contacts set last_activity_at = now() where id = '${C_A}' returning 1) select count(*) from w;
        `);
        expect(upd.trim().split("\n").pop()).toBe("1");
      });

      it("a RPC da ingestão do WhatsApp (fn_upsert_wa_contact, definer) cria o contato com a conta de serviço", () => {
        const out = sql(`
          set role service_role;
          select public.fn_upsert_wa_contact('${ORG}', 'phone', '55119999${ligado ? "0002" : "0001"}', null, 'chat-p1b-${ligado}', 'P1B ingestao');
        `);
        expect(out.trim().split("\n").pop()).toMatch(/^[0-9a-f-]{36}$/);
      });

      it("o pool pg do agent-engine (dono da tabela, sem papel de sessão) segue atualizando o contato", () => {
        const out = sql(`
          with w as (update public.contacts set force_human = true where id = '${C_A}' and organization_id = '${ORG}' returning 1)
          select count(*) from w;
        `);
        expect(out.trim().split("\n").pop()).toBe("1");
      });

      it("a importação (sessão de atendente, `requireRole(\"agent\")` na rota) segue inserindo contato", () => {
        expect(
          writeCountAs(AG_A, `insert into public.contacts (organization_id, display_name, source, created_by_user_id) values ('${ORG}', 'P1B-import-${ligado}', 'import', '${AG_A}')`),
        ).toBe(1);
      });
    });
  }
});

/**
 * EQUIVALÊNCIA (a otimização de desempenho da lista de tarefas): as regras "com contexto" (`fn_lead_visible_ctx`,
 * `fn_conv_visible_ctx`, `fn_can_view_contact_ctx`) existem só para não reler papel e interruptor a cada linha. Aqui cada uma é
 * comparada, linha a linha e usuário a usuário, com a regra de REFERÊNCIA (`fn_can_view_lead`, `fn_can_view_conversation`,
 * `fn_can_view_contact`), em todas as combinações de modo de visibilidade e isolamento por departamento. Quem mudar a regra de
 * referência sem mudar a cópia reprova aqui. Namespace `0273bbbb`.
 */
describe("0274 · as regras com contexto são IGUAIS às de referência", () => {
  const E = "0273bbbb-0000-4000-8000-000000000001";
  const V = (n: number) => `0273bbbb-1111-4000-8000-00000000000${n}`;
  const EU = { ger_x: V(1), ger_y: V(2), ag_x: V(3), ag_y: V(4), ag_livre: V(5), leitor_x: V(6), leitor_livre: V(7), ger_livre: V(8), admin: V(9) };
  const UX = "0273bbbb-6666-4000-8000-000000000001", UY = "0273bbbb-6666-4000-8000-000000000002";
  const DX = "0273bbbb-4444-4000-8000-000000000001", DY = "0273bbbb-4444-4000-8000-000000000002", DS = "0273bbbb-4444-4000-8000-000000000003";
  const PX = "0273bbbb-7777-4000-8000-000000000001", PY = "0273bbbb-7777-4000-8000-000000000002", PS = "0273bbbb-7777-4000-8000-000000000003";
  const n = (g: number) => `0273bbbb-aaaa-4000-8000-${String(g).padStart(12, "0")}`;

  beforeAll(() => {
    const papeis: [string, string][] = [[EU.ger_x, "manager"], [EU.ger_y, "manager"], [EU.ag_x, "agent"], [EU.ag_y, "agent"], [EU.ag_livre, "agent"],
      [EU.leitor_x, "viewer"], [EU.leitor_livre, "viewer"], [EU.ger_livre, "manager"], [EU.admin, "admin"]];
    sql(`
      insert into auth.users (id, email) values ${papeis.map(([id], i) => `('${id}', 'eq-${i}@invariant.test')`).join(", ")} on conflict do nothing;
      insert into public.organizations (id, slug, legal_name, display_name, settings) values ('${E}', 'p1b-eq', 'Eq', 'Eq', '{}'::jsonb) on conflict do nothing;
      insert into public.user_organizations (user_id, organization_id, role, accepted_at) values ${papeis.map(([id, r]) => `('${id}', '${E}', '${r}', now())`).join(", ")} on conflict do nothing;
      insert into public.organization_units (id, organization_id, name) values ('${UX}', '${E}', 'X'), ('${UY}', '${E}', 'Y') on conflict do nothing;
      insert into public.departments (id, organization_id, name, unit_id) values ('${DX}', '${E}', 'DX', '${UX}'), ('${DY}', '${E}', 'DY', '${UY}'), ('${DS}', '${E}', 'DS', null) on conflict do nothing;
      insert into public.department_members (organization_id, department_id, user_id) values ('${E}', '${DX}', '${EU.ag_x}'), ('${E}', '${DY}', '${EU.ag_y}'), ('${E}', '${DX}', '${EU.leitor_x}') on conflict do nothing;
      insert into public.crm_pipelines (id, organization_id, name, slug, department_id) values
        ('${PX}', '${E}', 'FX', 'eq-x', '${DX}'), ('${PY}', '${E}', 'FY', 'eq-y', '${DY}'), ('${PS}', '${E}', 'FS', 'eq-s', null) on conflict do nothing;
      insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
        ('${n(901)}', '${E}', '${PX}', 'Novo', 'novo', 1), ('${n(902)}', '${E}', '${PY}', 'Novo', 'novo', 1), ('${n(903)}', '${E}', '${PS}', 'Novo', 'novo', 1) on conflict do nothing;
      insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values
        ('${E}', '${PX}', '${EU.ag_x}'), ('${E}', '${PY}', '${EU.ag_y}'), ('${E}', '${PX}', '${EU.leitor_x}'), ('${E}', '${PS}', '${EU.ag_livre}') on conflict do nothing;
      insert into public.manager_units (organization_id, unit_id, user_id) values ('${E}', '${UX}', '${EU.ger_x}'), ('${E}', '${UY}', '${EU.ger_y}') on conflict do nothing;
      -- contatos: 1 só com negócio, 2 só com conversa, 3 com os dois, 4 órfão do atendente X, 5 órfão sem criador, 6 negócio em funil sem departamento
      insert into public.contacts (id, organization_id, display_name, created_by_user_id) values
        ('${n(1)}', '${E}', 'c1', null), ('${n(2)}', '${E}', 'c2', null), ('${n(3)}', '${E}', 'c3', null),
        ('${n(4)}', '${E}', 'c4', '${EU.ag_x}'), ('${n(5)}', '${E}', 'c5', null), ('${n(6)}', '${E}', 'c6', null) on conflict do nothing;
      insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, contact_id, owner_user_id) values
        ('${n(101)}', '${E}', '${PX}', '${n(901)}', 'l1', '${n(1)}', null), ('${n(102)}', '${E}', '${PY}', '${n(902)}', 'l1b', '${n(1)}', '${EU.ag_y}'),
        ('${n(103)}', '${E}', '${PX}', '${n(901)}', 'l3', '${n(3)}', '${EU.ag_x}'), ('${n(104)}', '${E}', '${PS}', '${n(903)}', 'l6', '${n(6)}', null),
        ('${n(105)}', '${E}', '${PX}', '${n(901)}', 'l7', null, '${EU.ag_livre}') on conflict do nothing;
      insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values ('${n(950)}', '${E}', 'eq-canal', decode('00', 'hex')) on conflict do nothing;
      insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, department_id, assigned_to_user_id) values
        ('${n(201)}', '${E}', '${n(2)}', '${n(950)}', 'open', '${DX}', null), ('${n(202)}', '${E}', '${n(2)}', '${n(950)}', 'open', '${DY}', '${EU.ag_y}'),
        ('${n(203)}', '${E}', '${n(3)}', '${n(950)}', 'open', '${DY}', null), ('${n(204)}', '${E}', '${n(5)}', '${n(950)}', 'open', null, null),
        ('${n(205)}', '${E}', '${n(5)}', '${n(950)}', 'open', '${DS}', '${EU.ag_x}') on conflict do nothing;
      insert into public.crm_tasks (id, organization_id, title, lead_id, contact_id, assigned_to, created_by) values
        ('${n(301)}', '${E}', 't1', '${n(101)}', null, null, '${EU.ger_livre}'), ('${n(302)}', '${E}', 't2', '${n(102)}', null, null, '${EU.ger_livre}'),
        ('${n(303)}', '${E}', 't3', null, '${n(2)}', null, '${EU.ger_livre}'), ('${n(304)}', '${E}', 't4', null, '${n(4)}', null, '${EU.ger_livre}'),
        ('${n(305)}', '${E}', 't5', '${n(104)}', null, null, '${EU.ger_livre}'), ('${n(306)}', '${E}', 't6', null, '${n(5)}', null, '${EU.ger_livre}') on conflict do nothing;
    `);
  });

  // Como superusuário (sem RLS) mas com a sessão do usuário: as funções `security definer` leem `auth.uid()` da claim.
  const como = (uid: string, consulta: string): number => {
    const out = sql(`select set_config('request.jwt.claims', '{"sub":"${uid}"}', false); ${consulta}`);
    return Number(out.trim().split("\n").pop());
  };
  const ctx = (alias: string) => `(select public.fn_ctx_alcance() as m, public.fn_ctx_alcance() -> ${alias}.organization_id::text as c) x`;

  // As três cópias e a tarefa de 7 argumentos, contra a referência, para TODO usuário (inclui o admin) e toda linha. O interruptor ligado
  // exige o isolamento por departamento (trigger `fn_guard_isolamento_sob_unidades`); desligado, as duas combinações existem.
  const cenarios: Array<{ modo: string; ligado: boolean; isolamento: boolean }> = [];
  for (const modo of ["all", "own_and_unassigned", "own"]) {
    cenarios.push({ modo, ligado: true, isolamento: true });
    cenarios.push({ modo, ligado: false, isolamento: true });
    cenarios.push({ modo, ligado: false, isolamento: false });
  }
  for (const { modo, ligado, isolamento } of cenarios) {
    it(`modo ${modo}, interruptor ${ligado ? "ligado" : "DESLIGADO"}, isolamento ${isolamento ? "ligado" : "desligado"}: negócio, conversa, contato e tarefa dão o mesmo que a referência (admin incluído)`, () => {
      sql(`update public.organizations set settings = jsonb_build_object('visibility_mode', '${modo}',
             'department_isolation', jsonb_build_object('enabled', ${isolamento}), 'unit_access', jsonb_build_object('enabled', ${ligado})) where id = '${E}'`);
      for (const [nome, uid] of Object.entries(EU)) {
        const dif = (rotulo: string, q: string) => expect(como(uid, q), `${rotulo} · ${nome}`).toBe(0);
        dif("negócio", `select count(*) from public.crm_leads l, lateral ${ctx("l")} where l.organization_id = '${E}'
          and private_acesso.fn_lead_visible_ctx(l.organization_id, l.pipeline_id, l.owner_user_id, x.c->>'papel', (x.c->>'ligado')::boolean, x.c->>'modo', '${uid}')
              is distinct from public.fn_can_view_lead(l.organization_id, l.owner_user_id, l.pipeline_id)`);
        dif("conversa", `select count(*) from public.conversations c, lateral ${ctx("c")} where c.organization_id = '${E}'
          and private_acesso.fn_conv_visible_ctx(c.organization_id, c.assigned_to_user_id, c.department_id, x.c->>'papel', (x.c->>'ligado')::boolean, (x.c->>'isolamento')::boolean, x.c->>'modo', '${uid}')
              is distinct from public.fn_can_view_conversation(c.organization_id, c.assigned_to_user_id, c.department_id)`);
        dif("contato", `select count(*) from public.contacts k, lateral ${ctx("k")} where k.organization_id = '${E}'
          and private_acesso.fn_can_view_contact_ctx(k.organization_id, k.id, x.m, '${uid}') is distinct from public.fn_can_view_contact(k.organization_id, k.id)`);
        // tarefa: a de 7 argumentos (contexto) contra a regra escrita com as funções de referência
        dif("tarefa", `select count(*) from public.crm_tasks t, lateral ${ctx("t")} where t.organization_id = '${E}'
          and private_acesso.fn_can_view_task(t.organization_id, t.lead_id, t.contact_id, t.assigned_to, t.created_by, x.m, '${uid}')
              is distinct from (
                (not public.fn_unit_access_on(t.organization_id) and (not ${isolamento}
                   or public.fn_user_role_in_org(t.organization_id) = 'manager'
                   -- 0287: sem negócio, vale dividir departamento com quem criou ou recebeu (contato é de todos e não abre a tarefa)
                   or (t.lead_id is null and exists (
                         select 1 from public.department_members a where a.user_id = '${uid}' and a.organization_id = t.organization_id
                            and a.department_id in (select b.department_id from public.department_members b
                                                     where b.organization_id = t.organization_id and b.user_id in (t.created_by, t.assigned_to))))))
                or public.fn_user_role_in_org(t.organization_id) = 'admin'
                or coalesce(t.assigned_to = '${uid}', false) or coalesce(t.created_by = '${uid}', false)
                or case when t.lead_id is not null then coalesce((select public.fn_can_view_lead(l.organization_id, l.owner_user_id, l.pipeline_id)
                                                                    from public.crm_leads l where l.id = t.lead_id), false)
                        when t.contact_id is not null and public.fn_unit_access_on(t.organization_id) then public.fn_can_view_contact(t.organization_id, t.contact_id)
                        else false end)`);
      }
    });
  }

  it("as cópias vivem em private_acesso: a anon não as chama, e em public elas NÃO existem (não são RPC)", () => {
    const falha = (script: string): string => {
      try { sql(script); } catch (e) { const err = e as { stderr?: Buffer | string; message?: string }; return String(err.stderr ?? "") + String(err.message ?? ""); }
      return "";
    };
    expect(falha(`set role anon; select private_acesso.fn_lead_visible_ctx('${E}', '${PX}', null, 'admin', true, 'all', '${EU.admin}')`)).toMatch(/permission denied for schema private_acesso/);
    expect(sql(`select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname in ('fn_lead_visible_ctx', 'fn_conv_visible_ctx', 'fn_can_view_contact_ctx')`)).toBe("0");
    // a policy de tarefa (que roda com o papel de quem consulta) alcança o schema: o atendente do cenário lê a própria tarefa por ela
    sql(`update public.organizations set settings = jsonb_build_object('visibility_mode', 'all', 'department_isolation', jsonb_build_object('enabled', true),
           'unit_access', jsonb_build_object('enabled', true)) where id = '${E}'`);
    expect(countAs(EU.ger_livre, `select count(*) from public.crm_tasks where organization_id = '${E}'`)).toBeGreaterThan(0);
  });
});
