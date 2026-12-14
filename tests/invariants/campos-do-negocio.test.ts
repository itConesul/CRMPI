import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * CAMPOS DO NEGÓCIO — T1 (schema), migration 0269 (`docs/specs/sdd/campos-do-negocio/`).
 *
 *  - CA-3: "Indicado Por" aceita uma pessoa do CRM OU um texto, nunca os dois (o banco recusa, não só a rota).
 *  - RNF-2/CA-9: as nove colunas nascem nulas; negócio antigo não muda, `source` e o índice de idempotência seguem intactos.
 *  - O banco recusa pessoa indicadora de OUTRA organização (FK composta) e não apaga o negócio se a pessoa sair.
 *  - `person_type` só aceita 'pf' e 'pj'; `origin` e `interest_area` NÃO têm lista (vocabulário aberto, D3/D4).
 *
 * Sabotagem (à mão, ver o PR): remover `crm_leads_referred_by_contact_fk` reprova o teste da FK; remover
 * `crm_leads_referred_by_exclusivo_check` reprova o CA-3.
 */

const id = (bloco: string, n: number) => `0269aaaa-${bloco}-4000-8000-00000000000${n}`;
const ORG = id("0000", 1);
const ORG_B = id("0000", 2);
const PESSOA = id("3333", 1); // dona do negócio
const INDICADORA = id("3333", 2);
const EFEMERA = id("3333", 3); // só serve para ser apagada
const PESSOA_FORA = id("3333", 4);
const FUNIL = id("4444", 1);
const ETAPA = id("5555", 1);
const NEG = id("6666", 1);
const NEG_ANTIGO = id("6666", 2);

function erroDe(comando: string): string {
  try {
    sql(comando);
    return "";
  } catch (err) {
    return String((err as { stderr?: Buffer | string }).stderr ?? "");
  }
}

const COLUNAS = [
  "referred_by_contact_id",
  "referred_by_text",
  "origin",
  "origin_url",
  "origin_comment",
  "ads_campaign",
  "interest_area",
  "person_type",
  "company_incorporated",
];

beforeAll(() => {
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'campos-inv', 'Campos', 'Campos', '{"visibility_mode": "all"}'::jsonb),
      ('${ORG_B}', 'campos-inv-b', 'Outra', 'Outra', '{"visibility_mode": "all"}'::jsonb) on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name) values
      ('${PESSOA}', '${ORG}', 'Pessoa'), ('${INDICADORA}', '${ORG}', 'Indicadora'), ('${EFEMERA}', '${ORG}', 'Efêmera'),
      ('${PESSOA_FORA}', '${ORG_B}', 'Pessoa de fora') on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug) values ('${FUNIL}', '${ORG}', 'Funil', 'funil-campos') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${ETAPA}', '${ORG}', '${FUNIL}', 'Entrada', 'entrada-campos', 1) on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, contact_id, title) values
      ('${NEG}', '${ORG}', '${FUNIL}', '${ETAPA}', '${PESSOA}', 'Negócio'),
      ('${NEG_ANTIGO}', '${ORG}', '${FUNIL}', '${ETAPA}', '${PESSOA}', 'Negócio antigo') on conflict do nothing;
  `);
});

describe("RNF-2 / CA-9 · o que já existe não muda", () => {
  it("as nove colunas existem, são nullable e nascem nulas no negócio antigo", () => {
    const n = sql(`select count(*) from information_schema.columns where table_schema='public' and table_name='crm_leads'
      and is_nullable='YES' and column_name in (${COLUNAS.map((c) => `'${c}'`).join(",")})`).trim();
    expect(n).toMatch(/9$/);
    const preenchidas = sql(`select count(*) from public.crm_leads where id = '${NEG_ANTIGO}' and ${COLUNAS.map((c) => `${c} is null`).join(" and ")}`).trim();
    expect(preenchidas).toMatch(/1$/);
  });

  it("`source` e o índice de idempotência com `external_id` seguem como eram", () => {
    expect(sql(`select count(*) from pg_indexes where schemaname='public' and indexname='uniq_crm_leads_org_source_external'`).trim()).toMatch(/1$/);
    expect(sql(`select source from public.crm_leads where id = '${NEG_ANTIGO}'`)).toContain("manual");
  });

  it("os três índices parciais dos filtros existem", () => {
    const n = sql(`select count(*) from pg_indexes where schemaname='public' and tablename='crm_leads'
      and indexname in ('idx_crm_leads_origin','idx_crm_leads_ads_campaign','idx_crm_leads_interest_area')`).trim();
    expect(n).toMatch(/3$/);
  });
});

describe("CA-3 · Indicado Por: pessoa OU texto, nunca os dois", () => {
  it("só a pessoa, só o texto ou nenhum dos dois são aceitos", () => {
    sql(`update public.crm_leads set referred_by_contact_id = '${INDICADORA}' where id = '${NEG}'`);
    sql(`update public.crm_leads set referred_by_contact_id = null, referred_by_text = 'Fulano da feira' where id = '${NEG}'`);
    sql(`update public.crm_leads set referred_by_text = null where id = '${NEG}'`);
  });

  it("os dois ao mesmo tempo são recusados pelo banco", () => {
    expect(
      erroDe(`update public.crm_leads set referred_by_contact_id = '${INDICADORA}', referred_by_text = 'Fulano' where id = '${NEG}'`),
    ).toContain("crm_leads_referred_by_exclusivo_check");
  });
});

describe("a pessoa indicadora é da MESMA organização", () => {
  it("pessoa de outra organização é recusada pela FK composta", () => {
    expect(erroDe(`update public.crm_leads set referred_by_contact_id = '${PESSOA_FORA}' where id = '${NEG}'`)).toContain(
      "crm_leads_referred_by_contact_fk",
    );
  });

  it("apagar a pessoa indicadora não apaga o negócio: só zera o vínculo", () => {
    sql(`
      update public.crm_leads set referred_by_contact_id = '${EFEMERA}' where id = '${NEG}';
      delete from public.contacts where id = '${EFEMERA}';
    `);
    expect(sql(`select count(*) from public.crm_leads where id = '${NEG}' and referred_by_contact_id is null`).trim()).toMatch(/1$/);
  });
});

describe("vocabulário: fechado só onde são dois valores", () => {
  it("person_type aceita 'pf' e 'pj' e recusa o resto", () => {
    sql(`update public.crm_leads set person_type = 'pf' where id = '${NEG}'`);
    sql(`update public.crm_leads set person_type = 'pj' where id = '${NEG}'`);
    expect(erroDe(`update public.crm_leads set person_type = 'mei' where id = '${NEG}'`)).toContain("crm_leads_person_type_check");
  });

  it("origin e interest_area aceitam qualquer valor (a lista vive em settings, não no banco)", () => {
    sql(`update public.crm_leads set origin = 'Indicação de parceiro', interest_area = 'Tributário' where id = '${NEG}'`);
  });

  it("o tamanho é limitado: comentário de origem até 1000, URL até 2000", () => {
    sql(`update public.crm_leads set origin_comment = repeat('a', 1000), origin_url = 'https://x.test/' || repeat('a', 1985) where id = '${NEG}'`);
    expect(erroDe(`update public.crm_leads set origin_comment = repeat('a', 1001) where id = '${NEG}'`)).toContain(
      "crm_leads_campos_do_negocio_tamanho_check",
    );
  });
});
