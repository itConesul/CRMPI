import { beforeAll, describe, expect, it } from "vitest";

import { countAs, lastLine, sql } from "./gov-helpers";

/**
 * VALIDAÇÃO DA HIERARQUIA DO PILOTO (#72, decisão do dono de 2026-12-18) e CA-17 do painel de supervisão.
 *
 * A decisão: o piloto só é liberado com `unit_access` E `department_isolation` ATIVOS E VALIDADOS JUNTOS, numa matriz com
 * duas unidades de departamentos distintos e perfis de administrador, gerente e atendente, confirmando os acessos permitidos pela
 * hierarquia e a separação entre unidades **nas listagens e nas consultas diretas por ID**.
 *
 * Os invariantes anteriores (`visibilidade-por-unidade`, `p1d1-*`, `contato-por-alcance`) ligam só o `unit_access`. Aqui os DOIS
 * controles estão ligados, e cada papel é medido de duas maneiras sobre os mesmos objetos:
 *  - LISTAGEM  `select count(*) from <tabela>`: quantos objetos a pessoa enxerga;
 *  - POR ID    `select … where id = <objeto da outra unidade>`: o que a RLS devolve a quem já sabe o identificador.
 * A segunda é a que importa para segurança: uma tela que filtra a lista não protege quem digita o id.
 *
 * Objetos: conversa, contato, funil, negócio (card) e tarefa. Compromissos da agenda dependem do #348 (a 0280 trata o compromisso
 * sem conversa) e entram num caso próprio, marcado, quando ele estiver na `develop` — ver o último `describe`.
 *
 * O CA-17 do painel (gerente de uma unidade só vê a sua; o de duas vê as duas; admin vê tudo) é provado em `fn_painel_supervisao`.
 * O atendente que digita a URL: rota 403 em `app/api/v1/supervision/route.test.ts` e redirect da página em
 * `tests/e2e/painel-de-supervisao.spec.ts` (CA-01).
 *
 * Namespace `0d1e…`: os arquivos rodam em paralelo no mesmo container.
 */
const ORG = "0d1e0000-0000-4000-8000-000000000001";
const ORG_VIZ = "0d1e0000-0000-4000-8000-000000000002";
const U = (n: number) => `0d1e1111-0000-4000-8000-00000000000${n}`;
const ADMIN = U(1);
const GER_CON = U(2); // gerente só da unidade Cone Sul
const GER_MON = U(3); // gerente só da unidade Montanes
const GER_DUAS = U(4); // gerente das duas
const AG_CON = U(5); // atendente do departamento Cone Sul, com o funil dele liberado
const AG_MON = U(6);
const VW_CON = U(7); // leitor do departamento Cone Sul, com o funil dele liberado
const GER_VIZ = U(8); // gerente de OUTRA organização
const USUARIOS: Array<[string, string, string]> = [
  [ADMIN, ORG, "admin"],
  [GER_CON, ORG, "manager"],
  [GER_MON, ORG, "manager"],
  [GER_DUAS, ORG, "manager"],
  [AG_CON, ORG, "agent"],
  [AG_MON, ORG, "agent"],
  [VW_CON, ORG, "viewer"],
  [GER_VIZ, ORG_VIZ, "manager"],
];

const UNIT_CON = "0d1e3333-0000-4000-8000-000000000001";
const UNIT_MON = "0d1e3333-0000-4000-8000-000000000002";
const D_CON = "0d1e4444-0000-4000-8000-000000000001";
const D_MON = "0d1e4444-0000-4000-8000-000000000002";
const P_CON = "0d1e7777-0000-4000-8000-000000000001";
const P_MON = "0d1e7777-0000-4000-8000-000000000002";
const ST_CON = "0d1e5555-0000-4000-8000-000000000001";
const ST_MON = "0d1e5555-0000-4000-8000-000000000002";
const LEAD_CON = "0d1e8888-0000-4000-8000-000000000001";
const LEAD_MON = "0d1e8888-0000-4000-8000-000000000002";
const CT_CON = "0d1e2222-0000-4000-8000-000000000001";
const CT_MON = "0d1e2222-0000-4000-8000-000000000002";
const CONV_CON = "0d1e9999-0000-4000-8000-000000000001";
const CONV_MON = "0d1e9999-0000-4000-8000-000000000002";
const TASK_CON = "0d1eaaaa-0000-4000-8000-000000000001";
const TASK_MON = "0d1eaaaa-0000-4000-8000-000000000002";
const SESSAO = "0d1e6666-0000-4000-8000-000000000001";

/** Quantas linhas de `tabela` a pessoa enxerga na organização (listagem). */
// `crm_pipelines` filtra pelo slug da fixture: a organização nasce com um funil padrão, sem departamento, que todo gerente vê (B1).
const lista = (quem: string, tabela: string) =>
  countAs(quem, `select count(*) from public.${tabela} where organization_id = '${ORG}'${tabela === "crm_pipelines" ? " and slug like 'hier-%'" : ""}`);
/** O objeto, pedido pelo identificador: 1 se a RLS o devolve, 0 se não. */
const porId = (quem: string, tabela: string, id: string) => countAs(quem, `select count(*) from public.${tabela} where id = '${id}'`);

beforeAll(() => {
  sql(`
    delete from public.organizations where id in ('${ORG}', '${ORG_VIZ}');
    delete from auth.users where id in (${USUARIOS.map(([id]) => `'${id}'`).join(",")});
  `);
  sql(`
    insert into auth.users (id, email) values ${USUARIOS.map(([id], i) => `('${id}', 'hier-${i}@invariant.test')`).join(", ")};
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'hier-piloto', 'Hierarquia', 'Hierarquia', '{"visibility_mode":"all"}'::jsonb),
      ('${ORG_VIZ}', 'hier-viz', 'Vizinha', 'Vizinha', '{}'::jsonb);
    insert into public.user_organizations (user_id, organization_id, role, accepted_at)
      values ${USUARIOS.map(([id, org, role]) => `('${id}', '${org}', '${role}', now())`).join(", ")};
    insert into public.organization_units (id, organization_id, name) values ('${UNIT_CON}', '${ORG}', 'Cone Sul'), ('${UNIT_MON}', '${ORG}', 'Montanes');
    insert into public.departments (id, organization_id, name, unit_id) values
      ('${D_CON}', '${ORG}', 'Comercial Cone Sul', '${UNIT_CON}'), ('${D_MON}', '${ORG}', 'Comercial Montanes', '${UNIT_MON}');
    insert into public.manager_units (organization_id, unit_id, user_id) values
      ('${ORG}', '${UNIT_CON}', '${GER_CON}'), ('${ORG}', '${UNIT_MON}', '${GER_MON}'),
      ('${ORG}', '${UNIT_CON}', '${GER_DUAS}'), ('${ORG}', '${UNIT_MON}', '${GER_DUAS}');
    insert into public.department_members (organization_id, department_id, user_id) values
      ('${ORG}', '${D_CON}', '${AG_CON}'), ('${ORG}', '${D_MON}', '${AG_MON}'), ('${ORG}', '${D_CON}', '${VW_CON}');
    insert into public.crm_pipelines (id, organization_id, name, slug, department_id) values
      ('${P_CON}', '${ORG}', 'Funil Cone Sul', 'hier-con', '${D_CON}'), ('${P_MON}', '${ORG}', 'Funil Montanes', 'hier-mon', '${D_MON}');
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${ST_CON}', '${ORG}', '${P_CON}', 'Novo', 'novo', 1), ('${ST_MON}', '${ORG}', '${P_MON}', 'Novo', 'novo', 1);
    insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values
      ('${ORG}', '${P_CON}', '${AG_CON}'), ('${ORG}', '${P_MON}', '${AG_MON}'), ('${ORG}', '${P_CON}', '${VW_CON}');
    insert into public.contacts (id, organization_id, display_name) values
      ('${CT_CON}', '${ORG}', 'Cliente Cone Sul'), ('${CT_MON}', '${ORG}', 'Cliente Montanes');
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, contact_id) values
      ('${LEAD_CON}', '${ORG}', '${P_CON}', '${ST_CON}', 'Card Cone Sul', '${CT_CON}'),
      ('${LEAD_MON}', '${ORG}', '${P_MON}', '${ST_MON}', 'Card Montanes', '${CT_MON}');
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
      values ('${SESSAO}', '${ORG}', 'hier-canal', decode('00', 'hex'));
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, channel, status, department_id, assigned_to_user_id) values
      ('${CONV_CON}', '${ORG}', '${CT_CON}', '${SESSAO}', 'whatsapp', 'claimed', '${D_CON}', '${AG_CON}'),
      ('${CONV_MON}', '${ORG}', '${CT_MON}', '${SESSAO}', 'whatsapp', 'claimed', '${D_MON}', '${AG_MON}');
    insert into public.crm_tasks (id, organization_id, title, lead_id, created_by) values
      ('${TASK_CON}', '${ORG}', 'Tarefa Cone Sul', '${LEAD_CON}', '${GER_CON}'),
      ('${TASK_MON}', '${ORG}', 'Tarefa Montanes', '${LEAD_MON}', '${GER_MON}');
    -- OS DOIS controles, como o piloto exige. O banco recusa ligar o primeiro sem o segundo.
    update public.organizations
       set settings = settings || '{"department_isolation":{"enabled":true},"unit_access":{"enabled":true}}'::jsonb
     where id = '${ORG}';
  `);
});

/** O que cada papel enxerga: [conversas, contatos, funis, negócios, tarefas]. A ordem das colunas é a de `OBJETOS`. */
const OBJETOS = [
  ["conversations", "conversa"],
  ["contacts", "contato"],
  ["crm_pipelines", "funil"],
  ["crm_leads", "negócio"],
  ["crm_tasks", "tarefa"],
] as const;

const DA_CONE_SUL: Record<(typeof OBJETOS)[number][0], string> = {
  conversations: CONV_CON,
  contacts: CT_CON,
  crm_pipelines: P_CON,
  crm_leads: LEAD_CON,
  crm_tasks: TASK_CON,
};
const DA_MONTANES: Record<(typeof OBJETOS)[number][0], string> = {
  conversations: CONV_MON,
  contacts: CT_MON,
  crm_pipelines: P_MON,
  crm_leads: LEAD_MON,
  crm_tasks: TASK_MON,
};

/** 'cone' | 'montanes' | 'ambas' | 'nenhuma': que unidades a pessoa enxerga, por papel. */
const ALCANCE: Array<[string, string, "cone" | "montanes" | "ambas"]> = [
  ["administrador", ADMIN, "ambas"],
  ["gerente da Cone Sul", GER_CON, "cone"],
  ["gerente da Montanes", GER_MON, "montanes"],
  ["gerente das duas unidades", GER_DUAS, "ambas"],
  ["atendente do departamento Cone Sul", AG_CON, "cone"],
  ["atendente do departamento Montanes", AG_MON, "montanes"],
  ["leitor do departamento Cone Sul", VW_CON, "cone"],
];

describe("os dois controles estão ligados (a premissa de tudo abaixo)", () => {
  it("unit_access e department_isolation true na organização do piloto", () => {
    expect(lastLine(sql(`select settings #>> '{unit_access,enabled}' || ',' || (settings #>> '{department_isolation,enabled}') from public.organizations where id = '${ORG}';`))).toBe("true,true");
  });

  it("o banco recusa desligar só o isolamento por departamento com a unidade ligada", () => {
    expect(() =>
      sql(`update public.organizations set settings = jsonb_set(settings, '{department_isolation,enabled}', 'false'::jsonb) where id = '${ORG}';`),
    ).toThrow(/department_isolation_required_by_unit_access/);
  });
});

describe("LISTAGEM: cada papel enxerga as unidades que a hierarquia lhe dá, e só elas", () => {
  for (const [rotulo, quem, alcance] of ALCANCE) {
    for (const [tabela, objeto] of OBJETOS) {
      it(`${rotulo} — ${objeto}`, () => {
        expect(lista(quem, tabela), `${rotulo} lendo ${tabela}`).toBe(alcance === "ambas" ? 2 : 1);
      });
    }
  }
});

describe("POR ID: quem conhece o identificador de um objeto de outra unidade não o lê", () => {
  for (const [rotulo, quem, alcance] of ALCANCE) {
    it(`${rotulo}: o que é da sua unidade abre; o da outra devolve zero linhas`, () => {
      for (const [tabela, objeto] of OBJETOS) {
        const doCone = porId(quem, tabela, DA_CONE_SUL[tabela]);
        const daMontanes = porId(quem, tabela, DA_MONTANES[tabela]);
        expect(doCone, `${rotulo} pedindo ${objeto} da Cone Sul por id`).toBe(alcance === "cone" || alcance === "ambas" ? 1 : 0);
        expect(daMontanes, `${rotulo} pedindo ${objeto} da Montanes por id`).toBe(alcance === "montanes" || alcance === "ambas" ? 1 : 0);
      }
    });
  }

  it("a fixture é de verdade (não compara zero com zero): o admin abre todos os objetos das duas unidades", () => {
    for (const [tabela] of OBJETOS) {
      expect(porId(ADMIN, tabela, DA_CONE_SUL[tabela])).toBe(1);
      expect(porId(ADMIN, tabela, DA_MONTANES[tabela])).toBe(1);
    }
  });

  it("o gerente de outra ORGANIZAÇÃO não abre nada, nem por id", () => {
    for (const [tabela] of OBJETOS) {
      expect(porId(GER_VIZ, tabela, DA_CONE_SUL[tabela])).toBe(0);
      expect(porId(GER_VIZ, tabela, DA_MONTANES[tabela])).toBe(0);
    }
  });
});

describe("ESCRITA: a separação entre unidades vale também para quem tenta mudar o que não vê", () => {
  const muda = (quem: string, dml: string): number =>
    Number(
      lastLine(
        sql(`set role authenticated; select set_config('request.jwt.claims', '{"sub":"${quem}"}', false);
             with r as (${dml} returning 1) select count(*) from r;`),
      ),
    );

  it("o gerente da Cone Sul não altera o negócio nem a tarefa da Montanes (0 linhas afetadas)", () => {
    expect(muda(GER_CON, `update public.crm_leads set title = 'invadido' where id = '${LEAD_MON}'`)).toBe(0);
    expect(muda(GER_CON, `update public.crm_tasks set title = 'invadida' where id = '${TASK_MON}'`)).toBe(0);
  });

  it("e altera o da sua própria unidade (a fixture permite escrita, o recorte é que barra)", () => {
    expect(muda(GER_CON, `update public.crm_leads set title = 'Card Cone Sul' where id = '${LEAD_CON}'`)).toBe(1);
  });

  it("o atendente da Montanes não altera o negócio da Cone Sul", () => {
    expect(muda(AG_MON, `update public.crm_leads set title = 'invadido' where id = '${LEAD_CON}'`)).toBe(0);
  });
});

// ── CA-17: o painel de supervisão ─────────────────────────────────────────────

type Painel = {
  na_fila: number;
  em_atendimento: number;
  finalizados_hoje: number;
  operadores: Array<{ user_id: string }>;
};

function painel(quem: string): Painel {
  return JSON.parse(
    lastLine(sql(`set role authenticated; select set_config('request.jwt.claims', '{"sub":"${quem}"}', false);
      select public.fn_painel_supervisao('${ORG}'::uuid, false);`)),
  );
}

describe("CA-17: o painel de supervisão respeita a unidade de quem o abre", () => {
  beforeAll(() => {
    // Os estados adicionais pertencem só à fixture do painel. Cada conversa usa um contato distinto.
    sql(`
      with cenarios(sufixo, departamento, estado) as (
        values
          ('000000000001', '${D_CON}'::uuid, 'pending'),
          ('000000000002', '${D_CON}'::uuid, 'closed'),
          ('000000000003', '${D_CON}'::uuid, 'closed'),
          ('000000000004', '${D_MON}'::uuid, 'pending'),
          ('000000000005', '${D_MON}'::uuid, 'pending'),
          ('000000000006', '${D_MON}'::uuid, 'closed')
      ), contatos as (
        insert into public.contacts (id, organization_id, display_name)
        select ('0d1ebbbb-0000-4000-8000-' || sufixo)::uuid, '${ORG}', 'Cliente CA-17 ' || sufixo
        from cenarios
        returning id
      )
      insert into public.conversations
        (organization_id, contact_id, channel_session_id, channel, status, department_id, bot_silenced_until, status_changed_at)
      select '${ORG}', c.id, '${SESSAO}', 'whatsapp', s.estado, s.departamento,
             case when s.estado = 'pending' then now() + interval '1 hour' end, now()
      from cenarios s
      join contatos c on c.id = ('0d1ebbbb-0000-4000-8000-' || s.sufixo)::uuid;
    `);
  });

  it.each([
    ["gerente da Cone Sul", GER_CON, { na_fila: 1, em_atendimento: 1, finalizados_hoje: 2 }],
    ["gerente da Montanes", GER_MON, { na_fila: 2, em_atendimento: 1, finalizados_hoje: 1 }],
    ["gerente das duas unidades", GER_DUAS, { na_fila: 3, em_atendimento: 2, finalizados_hoje: 3 }],
    ["administrador", ADMIN, { na_fila: 3, em_atendimento: 2, finalizados_hoje: 3 }],
  ] as const)("%s recebe os valores exatos de cada contador no seu alcance", (_, quem, esperado) => {
    expect(painel(quem)).toMatchObject(esperado);
  });

  it("a organização vizinha: o gerente dela recebe zeros", () => {
    const p = JSON.parse(
      lastLine(sql(`set role authenticated; select set_config('request.jwt.claims', '{"sub":"${GER_VIZ}"}', false);
        select public.fn_painel_supervisao('${ORG}'::uuid, false);`)),
    ) as Painel;
    expect(p).toMatchObject({ na_fila: 0, em_atendimento: 0, finalizados_hoje: 0, operadores: [] });
  });

  it("atendente e leitor não obtêm os dados do painel pela RPC", () => {
    for (const quem of [AG_CON, AG_MON, VW_CON]) {
      expect(painel(quem)).toMatchObject({
        na_fila: 0,
        em_atendimento: 0,
        finalizados_hoje: 0,
        operadores: [],
      });
    }
  });

  it("só enumera operadores no alcance do gerente, inclusive os que não têm conversas", () => {
    const vistos = (quem: string) => painel(quem).operadores.map((o) => o.user_id);
    expect(vistos(GER_CON)).toContain(AG_CON);
    expect(vistos(GER_CON)).not.toContain(AG_MON);
    expect(vistos(GER_CON)).not.toContain(GER_MON);
    expect(vistos(GER_MON)).toContain(AG_MON);
    expect(vistos(GER_MON)).not.toContain(AG_CON);
    expect(vistos(GER_DUAS)).toEqual(expect.arrayContaining([AG_CON, AG_MON]));
    expect(vistos(ADMIN)).toEqual(expect.arrayContaining([AG_CON, AG_MON]));
    expect(vistos(GER_VIZ)).toEqual([]);
  });
});
