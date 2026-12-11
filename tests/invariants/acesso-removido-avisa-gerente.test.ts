import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * Q-8 (decisão do dono): o atendente que perde o funil perde de vista os negócios dele ali, e o gerente é avisado com a
 * contagem. O aviso nasce dentro de `fn_substituir_vinculos_acesso`, na mesma transação da troca. Namespace `0261eeee`.
 */
const ORG = "0261eeee-0000-4000-8000-000000000001";
const ADMIN = "0261eeee-1111-4000-8000-000000000001";
const GERENTE = "0261eeee-1111-4000-8000-000000000002";
const AGENTE = "0261eeee-1111-4000-8000-000000000003";
const SEM_NEGOCIO = "0261eeee-1111-4000-8000-000000000004";
const PIPE = "0261eeee-7777-4000-8000-000000000001";
const STAGE = "0261eeee-8888-4000-8000-000000000001";

const trocar = (modo: string, fixa: string, ids: string[]) => `
  set role authenticated;
  select set_config('request.jwt.claims', '{"sub":"${ADMIN}"}', false);
  select public.fn_substituir_vinculos_acesso('${ORG}', '${modo}', '${fixa}', array[${ids.map((i) => `'${i}'::uuid`).join(",")}]::uuid[], '${ADMIN}');
`;
const avisos = () =>
  Number(sql(`select count(*) from public.agent_inbox_items where organization_id = '${ORG}' and kind = 'access_removed_with_cards';`).trim().split("\n").pop());
const darAcesso = (u: string) =>
  sql(`insert into public.user_pipeline_access (organization_id, pipeline_id, user_id, granted_by) values ('${ORG}', '${PIPE}', '${u}', '${ADMIN}') on conflict do nothing;`);

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${ADMIN}', 'av-admin@invariant.test'), ('${GERENTE}', 'av-ger@invariant.test'),
      ('${AGENTE}', 'av-ag@invariant.test'), ('${SEM_NEGOCIO}', 'av-sn@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values ('${ORG}', 'av-inv', 'Av Inv', 'Av Inv') on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${GERENTE}', '${ORG}', 'manager', now()),
      ('${AGENTE}', '${ORG}', 'agent', now()), ('${SEM_NEGOCIO}', '${ORG}', 'agent', now()) on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug) values ('${PIPE}', '${ORG}', 'Vendas', 'vendas-av') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values ('${STAGE}', '${ORG}', '${PIPE}', 'Novo', 'novo', 1) on conflict do nothing;
    insert into public.crm_leads (organization_id, pipeline_id, stage_id, title, owner_user_id) values
      ('${ORG}', '${PIPE}', '${STAGE}', 'N1', '${AGENTE}'), ('${ORG}', '${PIPE}', '${STAGE}', 'N2', '${AGENTE}');
  `);
});

describe("aviso ao gerente quando o atendente perde um funil com negócios abertos (Q-8)", () => {
  it("tirar quem NÃO tem negócio aberto no funil não avisa ninguém", () => {
    darAcesso(SEM_NEGOCIO);
    sql(trocar("funil_pessoas", PIPE, []));
    expect(avisos()).toBe(0);
  });

  it("tirar quem tem 2 negócios abertos gera UM aviso do funil, com a contagem", () => {
    darAcesso(AGENTE);
    sql(trocar("funil_pessoas", PIPE, []));
    expect(avisos()).toBe(1);
    const linha = sql(`select ref_kind || '|' || ref_id || '|' || body from public.agent_inbox_items where kind = 'access_removed_with_cards' and organization_id = '${ORG}';`).trim().split("\n").pop()!;
    expect(linha).toContain(`pipeline|${PIPE}|2 negócio(s)`);
  });

  it("pelo lado da pessoa (pessoa_funis) o aviso também nasce", () => {
    darAcesso(AGENTE);
    sql(trocar("pessoa_funis", AGENTE, []));
    expect(avisos()).toBe(2);
  });

  it("negócio ganho não conta: só os abertos se perdem de vista", () => {
    sql(`update public.crm_leads set status = 'won', closed_at = now() where organization_id = '${ORG}' and owner_user_id = '${AGENTE}';`);
    darAcesso(AGENTE);
    sql(trocar("funil_pessoas", PIPE, []));
    expect(avisos()).toBe(2); // continua 2: nada novo
  });

  it("o gerente vê o aviso na Central; o atendente não", () => {
    const como = (u: string) =>
      Number(sql(`set role authenticated; select set_config('request.jwt.claims', '{"sub":"${u}"}', false);
        select count(*) from public.agent_inbox_items where kind = 'access_removed_with_cards' and organization_id = '${ORG}';`).trim().split("\n").pop());
    expect(como(GERENTE)).toBe(2);
    expect(como(AGENTE)).toBe(0);
  });
});
