import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * O ASSISTENTE DE ATIVAÇÃO NO BANCO (spec 263, PR8, migration 0266; RF-14, RF-15). `fn_unit_access_preview` conta, em modo
 * leitura, o que mudaria; `fn_unit_access_grant_all` é o atalho explícito, idempotente, que nunca remove acesso. As duas só
 * são do servidor. Namespace `0266aaaa`.
 */
const ORG = "0266aaaa-0000-4000-8000-000000000001";
const OUTRA = "0266bbbb-0000-4000-8000-000000000002";
const U = (n: number) => `0266aaaa-1111-4000-8000-00000000000${n}`;
const AG1 = U(1), AG2 = U(2), VW = U(3), GER = U(4), ADMIN = U(5), AG_OUTRA = "0266bbbb-1111-4000-8000-000000000001";
const P1 = "0266aaaa-7777-4000-8000-000000000001";
const P2 = "0266aaaa-7777-4000-8000-000000000002";
const P_OUTRA = "0266bbbb-7777-4000-8000-000000000001";
const E1 = "0266aaaa-5555-4000-8000-000000000001";

const previa = () => JSON.parse(sql(`select public.fn_unit_access_preview('${ORG}')::text`)) as Record<string, number>;

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ${[AG1, AG2, VW, GER, ADMIN, AG_OUTRA].map((id, i) => `('${id}', 'aa-${i}@invariant.test')`).join(", ")} on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values ('${ORG}', 'aa-inv', 'Assistente', 'Assistente'), ('${OUTRA}', 'aa-inv-b', 'Outra', 'Outra') on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${AG1}', '${ORG}', 'agent', now()), ('${AG2}', '${ORG}', 'agent', now()), ('${VW}', '${ORG}', 'viewer', now()),
      ('${GER}', '${ORG}', 'manager', now()), ('${ADMIN}', '${ORG}', 'admin', now()), ('${AG_OUTRA}', '${OUTRA}', 'agent', now()) on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug) values ('${P1}', '${ORG}', 'F1', 'aa-1'), ('${P2}', '${ORG}', 'F2', 'aa-2'), ('${P_OUTRA}', '${OUTRA}', 'F3', 'aa-3') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values ('${E1}', '${ORG}', '${P1}', 'Novo', 'novo', 1) on conflict do nothing;
    insert into public.crm_leads (organization_id, pipeline_id, stage_id, title, owner_user_id) values ('${ORG}', '${P1}', '${E1}', 'do AG1', '${AG1}'), ('${ORG}', '${P1}', '${E1}', 'do AG2', '${AG2}'), ('${ORG}', '${P1}', '${E1}', 'sem dono', null);
    insert into public.user_pipeline_access (organization_id, pipeline_id, user_id) values ('${ORG}', '${P1}', '${AG1}') on conflict do nothing;
  `);
});

describe("0266 · a pré-visualização conta e não muda nada", () => {
  it("conta os grupos certos e SÓ da organização pedida", () => {
    const p = previa();
    expect(p.operadores).toBe(3); // 2 agents + 1 viewer; o da outra organização não entra
    expect(p.operadores_sem_nenhum_funil).toBe(2); // AG2 e VW
    expect(p.gerentes).toBe(1);
    expect(p.gerentes_sem_unidade).toBe(1);
    expect(p.funis).toBeGreaterThanOrEqual(2);
    expect(p.funis_sem_departamento).toBe(p.funis); // dado antigo: nenhum funil tem departamento aqui
  });

  it("os cards que deixariam de ser vistos pelo dono são os dos donos SEM acesso ao funil (Q-8): o de AG2, não o de AG1 nem o sem dono", () => {
    expect(previa().cards_que_saem_de_vista_do_dono).toBe(1);
  });

  it("rodar a prévia não grava nada", () => {
    const antes = sql(`select count(*) from public.user_pipeline_access where organization_id = '${ORG}'`);
    previa();
    previa();
    expect(sql(`select count(*) from public.user_pipeline_access where organization_id = '${ORG}'`)).toBe(antes);
    expect(sql(`select coalesce(settings #> '{unit_access,enabled}' = 'true'::jsonb, false)::text from public.organizations where id = '${ORG}'`)).toBe("false");
  });
});

describe("0266 · o atalho 'liberar todos os funis atuais aos atendentes atuais'", () => {
  it("dá a todo agent e viewer o que falta, e só deles, e só desta organização", () => {
    const n = Number(sql(`select public.fn_unit_access_grant_all('${ORG}', '${ADMIN}')`));
    // 3 operadores × (F1, F2 e o funil padrão da organização) − 1 que já existia (AG1 em F1)
    const funisDaOrg = Number(sql(`select count(*) from public.crm_pipelines where organization_id = '${ORG}' and not is_archived`));
    expect(n).toBe(3 * funisDaOrg - 1);
    expect(sql(`select count(*) from public.user_pipeline_access where organization_id = '${ORG}' and user_id = '${GER}'`)).toBe("0"); // gerente fora
    expect(sql(`select count(*) from public.user_pipeline_access where organization_id = '${OUTRA}'`)).toBe("0"); // outra organização intacta
    expect(sql(`select count(*) from public.user_pipeline_access where granted_by = '${ADMIN}'`)).toBe(String(n));
  });

  it("é idempotente: rodar de novo não concede nada nem duplica", () => {
    expect(Number(sql(`select public.fn_unit_access_grant_all('${ORG}', '${ADMIN}')`))).toBe(0);
  });

  it("depois dele ninguém fica sem funil e nenhum card sai de vista", () => {
    expect(previa().operadores_sem_nenhum_funil).toBe(0);
    expect(previa().cards_que_saem_de_vista_do_dono).toBe(0);
  });

  it("nunca remove acesso que já existia", () => {
    expect(sql(`select count(*) from public.user_pipeline_access where pipeline_id = '${P1}' and user_id = '${AG1}'`)).toBe("1");
  });
});

describe("0266 · o atalho não ressuscita quem saiu da equipe (revisão do #276, item 3)", () => {
  const SAIU = "0266aaaa-1111-4000-8000-000000000009";
  it("membro revogado não recebe acesso a funil nenhum, nem na primeira nem na segunda rodada", () => {
    sql(`insert into auth.users (id, email) values ('${SAIU}', 'aa-saiu@invariant.test') on conflict do nothing;
         insert into public.user_organizations (user_id, organization_id, role, accepted_at, revoked_at)
           values ('${SAIU}', '${ORG}', 'agent', now(), now()) on conflict do nothing;`);
    sql(`select public.fn_unit_access_grant_all('${ORG}', '${ADMIN}')`);
    sql(`select public.fn_unit_access_grant_all('${ORG}', '${ADMIN}')`);
    expect(sql(`select count(*) from public.user_pipeline_access where user_id = '${SAIU}'`)).toBe("0");
  });

  it("depois do atalho, 'Salvar acesso' do funil (troca da lista) segue funcionando: nenhum vínculo de quem saiu o trava", () => {
    // O 422 que a revisora mediu vinha de um vínculo de quem saiu e ficou na tabela. Com o atalho só criando para ativos,
    // a lista do funil contém apenas membros ativos.
    expect(sql(`select count(*) from public.user_pipeline_access a join public.user_organizations m
                 on m.organization_id = a.organization_id and m.user_id = a.user_id
                where a.organization_id = '${ORG}' and m.revoked_at is not null`)).toBe("0");
  });
});

describe("0266 · permissões", () => {
  it("as duas funções só são executáveis por service_role (nem anon, nem PUBLIC, nem authenticated)", () => {
    for (const a of ["fn_unit_access_preview(uuid)", "fn_unit_access_grant_all(uuid,uuid)"]) {
      expect(sql(`select has_function_privilege('anon', 'public.${a}', 'execute')::text || has_function_privilege('public', 'public.${a}', 'execute')::text || has_function_privilege('authenticated', 'public.${a}', 'execute')::text`), a).toBe("falsefalsefalse");
      expect(sql(`select has_function_privilege('service_role', 'public.${a}', 'execute')::text`), a).toBe("true");
    }
  });
});
