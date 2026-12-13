import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * NEGÓCIO COMO CENTRO — T2b, `fn_criar_negocio` (migration 0270, `docs/specs/sdd/negocio-como-centro/`).
 *
 *  - CA-1: dois cadastros com a MESMA pessoa e a MESMA empresa criam DOIS negócios (nunca deduplica).
 *  - Os quatro casos (pessoa nova ou existente × empresa nova ou existente), só pessoa, só empresa e participantes.
 *  - CA-8 (RNF-3): falha no meio NÃO deixa pessoa nem empresa para trás — inclusive a corrida de CPF (23505).
 *  - O banco recusa pessoa, empresa e participante de OUTRA organização (a definer não passa pela RLS).
 *  - Só o `service_role` executa a função.
 *
 * Sabotagem (à mão, ver o PR): fazer a função engolir a falha da inserção do negócio (`exception when others then null`)
 * deixa pessoa e empresa novas para trás e reprova o CA-8.
 */

const id = (bloco: string, n: number) => `0270aaaa-${bloco}-4000-8000-00000000000${n}`;
const ORG = id("0000", 1);
const ORG_B = id("0000", 2);
const ATOR = id("1111", 1);
const PESSOA = id("3333", 1);
const OUTRA = id("3333", 2);
const PESSOA_FORA = id("3333", 3);
const EMPRESA = id("2222", 1);
const EMPRESA_FORA = id("2222", 2);
const FUNIL = id("4444", 1);
const ETAPA = id("5555", 1);
const FUNIL_B = id("4444", 2);
const ETAPA_B = id("5555", 2);
const HASH_REPETIDO = "a".repeat(64);

function erroDe(comando: string): string {
  try {
    sql(comando);
    return "";
  } catch (err) {
    return String((err as { stderr?: Buffer | string }).stderr ?? "");
  }
}

const NEGOCIO = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({ pipeline_id: FUNIL, stage_id: ETAPA, title: "Negócio", position_in_stage: 1000, ...extra });

/** Chama a função e devolve o JSON de resposta. Dollar-quoting evita escapar aspas. */
function criar(opts: { negocio?: string; pessoa?: unknown; empresa?: unknown; participantes?: unknown[]; org?: string }) {
  const j = (v: unknown) => `$j$${JSON.stringify(v)}$j$::jsonb`;
  const out = sql(`select public.fn_criar_negocio(
    '${opts.org ?? ORG}', '${ATOR}', $j$${opts.negocio ?? NEGOCIO()}$j$::jsonb,
    ${opts.pessoa === undefined ? "null" : j(opts.pessoa)},
    ${opts.empresa === undefined ? "null" : j(opts.empresa)},
    ${j(opts.participantes ?? [])}
  )::text`);
  return JSON.parse(out.trim()) as {
    lead_id: string;
    contact_id: string | null;
    company_id: string | null;
    contact_created: boolean;
    company_created: boolean;
    participant_ids: string[];
  };
}

const conta = (consulta: string) => Number(sql(consulta).trim());
const contatos = () => conta(`select count(*) from public.contacts where organization_id = '${ORG}'`);
const empresas = () => conta(`select count(*) from public.crm_companies where organization_id = '${ORG}'`);
const negocios = () => conta(`select count(*) from public.crm_leads where organization_id = '${ORG}'`);

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${ATOR}', 'criar@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'criar-inv', 'Criar', 'Criar', '{"visibility_mode": "all"}'::jsonb),
      ('${ORG_B}', 'criar-inv-b', 'Outra', 'Outra', '{"visibility_mode": "all"}'::jsonb) on conflict do nothing;
    insert into public.crm_companies (id, organization_id, name) values
      ('${EMPRESA}', '${ORG}', 'Empresa A'), ('${EMPRESA_FORA}', '${ORG_B}', 'Empresa de fora') on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name) values
      ('${PESSOA}', '${ORG}', 'Pessoa'), ('${OUTRA}', '${ORG}', 'Outra pessoa'), ('${PESSOA_FORA}', '${ORG_B}', 'Pessoa de fora') on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug) values
      ('${FUNIL}', '${ORG}', 'Funil', 'funil-criar'), ('${FUNIL_B}', '${ORG_B}', 'Funil B', 'funil-criar-b') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${ETAPA}', '${ORG}', '${FUNIL}', 'Entrada', 'entrada-criar', 1), ('${ETAPA_B}', '${ORG_B}', '${FUNIL_B}', 'Entrada B', 'entrada-criar-b', 1) on conflict do nothing;
  `);
});

describe("CA-1 · cada cadastro cria um negócio novo", () => {
  it("a MESMA pessoa e a MESMA empresa, duas vezes, dão DOIS negócios ligados às mesmas pessoa e empresa", () => {
    const a = criar({ pessoa: { contact_id: PESSOA }, empresa: { company_id: EMPRESA } });
    const b = criar({ pessoa: { contact_id: PESSOA }, empresa: { company_id: EMPRESA } });
    expect(a.lead_id).not.toBe(b.lead_id);
    for (const r of [a, b]) {
      expect(r.contact_id).toBe(PESSOA);
      expect(r.company_id).toBe(EMPRESA);
      expect(r.contact_created).toBe(false);
      expect(r.company_created).toBe(false);
    }
    expect(conta(`select count(*) from public.crm_leads where contact_id = '${PESSOA}' and company_id = '${EMPRESA}'`)).toBeGreaterThanOrEqual(2);
  });
});

describe("os quatro casos, só pessoa e só empresa", () => {
  it("pessoa nova + empresa nova cria as duas e o negócio", () => {
    const antesC = contatos();
    const antesE = empresas();
    const r = criar({
      pessoa: { new: { name: "Nova Pessoa", email: "nova.pessoa@example.com" } },
      empresa: { new: { name: "Nova Empresa", cnpj: "12345678000195" } },
    });
    expect(r.contact_created && r.company_created).toBe(true);
    expect(contatos()).toBe(antesC + 1);
    expect(empresas()).toBe(antesE + 1);
    expect(sql(`select count(*) from public.crm_leads where id = '${r.lead_id}' and contact_id = '${r.contact_id}' and company_id = '${r.company_id}'`).trim()).toMatch(/1$/);
  });

  it("pessoa nova + empresa existente, e pessoa existente + empresa nova, criam só o que falta", () => {
    const antesC = contatos();
    const antesE = empresas();
    const a = criar({ pessoa: { new: { name: "Só Pessoa Nova" } }, empresa: { company_id: EMPRESA } });
    expect([a.contact_created, a.company_created]).toEqual([true, false]);
    const b = criar({ pessoa: { contact_id: OUTRA }, empresa: { new: { name: "Só Empresa Nova" } } });
    expect([b.contact_created, b.company_created]).toEqual([false, true]);
    expect(contatos()).toBe(antesC + 1);
    expect(empresas()).toBe(antesE + 1);
  });

  it("só pessoa e só empresa funcionam", () => {
    const soPessoa = criar({ pessoa: { contact_id: PESSOA } });
    expect(soPessoa.company_id).toBeNull();
    const soEmpresa = criar({ empresa: { company_id: EMPRESA } });
    expect(soEmpresa.contact_id).toBeNull();
    expect(sql(`select count(*) from public.crm_leads where id = '${soEmpresa.lead_id}' and contact_id is null and company_id = '${EMPRESA}'`).trim()).toMatch(/1$/);
  });

  it("participantes entram com papel, e a pessoa principal não pode ser participante", () => {
    const r = criar({
      pessoa: { contact_id: PESSOA },
      participantes: [{ contact_id: OUTRA, role: "Sócio" }],
    });
    expect(r.participant_ids).toHaveLength(1);
    expect(sql(`select role from public.crm_lead_participants where id = '${r.participant_ids[0]}'`)).toContain("Sócio");
    const antes = negocios();
    expect(erroDe(`select public.fn_criar_negocio('${ORG}', '${ATOR}', $j$${NEGOCIO()}$j$::jsonb, $j$${JSON.stringify({ contact_id: PESSOA })}$j$::jsonb, null, $j$${JSON.stringify([{ contact_id: PESSOA }])}$j$::jsonb)`)).toContain("participant_is_principal");
    expect(negocios()).toBe(antes);
  });
});

describe("CA-8 · falha no meio não deixa nada para trás", () => {
  it("pessoa e empresa novas + etapa que não é do funil: nenhuma das duas fica", () => {
    const antesC = contatos();
    const antesE = empresas();
    const antesN = negocios();
    const erro = erroDe(`select public.fn_criar_negocio('${ORG}', '${ATOR}',
      $j$${NEGOCIO({ stage_id: ETAPA_B })}$j$::jsonb,
      $j$${JSON.stringify({ new: { name: "Fantasma", email: "fantasma@example.com" } })}$j$::jsonb,
      $j$${JSON.stringify({ new: { name: "Empresa Fantasma" } })}$j$::jsonb)`);
    expect(erro).toContain("stage_pipeline_mismatch");
    expect([contatos(), empresas(), negocios()]).toEqual([antesC, antesE, antesN]);
  });

  it("participante de OUTRA organização recusa tudo: nem o negócio, nem a pessoa nova ficam", () => {
    const antesC = contatos();
    const antesN = negocios();
    const erro = erroDe(`select public.fn_criar_negocio('${ORG}', '${ATOR}', $j$${NEGOCIO()}$j$::jsonb,
      $j$${JSON.stringify({ new: { name: "Quase" } })}$j$::jsonb, null,
      $j$${JSON.stringify([{ contact_id: PESSOA_FORA }])}$j$::jsonb)`);
    expect(erro).toContain("crm_lead_participants_contact_org_fk");
    expect([contatos(), negocios()]).toEqual([antesC, antesN]);
  });

  it("corrida de CPF: o mesmo cpf_hash recusa com 23505 e a empresa nova do mesmo pedido não fica", () => {
    sql(`insert into public.contacts (organization_id, display_name, cpf_hash, cpf_encrypted) values ('${ORG}', 'Dona do CPF', '${HASH_REPETIDO}', '\\xdeadbeef'::bytea)`);
    const antesC = contatos();
    const antesE = empresas();
    const erro = erroDe(`select public.fn_criar_negocio('${ORG}', '${ATOR}', $j$${NEGOCIO()}$j$::jsonb,
      $j$${JSON.stringify({ new: { name: "Segunda", cpf_hash: HASH_REPETIDO, cpf_encrypted: "\\xdeadbeef" } })}$j$::jsonb,
      $j$${JSON.stringify({ new: { name: "Empresa da corrida" } })}$j$::jsonb)`);
    expect(erro).toContain("uniq_contacts_org_cpf");
    expect([contatos(), empresas()]).toEqual([antesC, antesE]);
  });
});

describe("o banco recusa o que é de outra organização", () => {
  it("pessoa e empresa de outra organização são recusadas", () => {
    expect(erroDe(`select public.fn_criar_negocio('${ORG}', '${ATOR}', $j$${NEGOCIO()}$j$::jsonb, $j$${JSON.stringify({ contact_id: PESSOA_FORA })}$j$::jsonb)`)).toContain("contact_not_found");
    expect(erroDe(`select public.fn_criar_negocio('${ORG}', '${ATOR}', $j$${NEGOCIO()}$j$::jsonb, null, $j$${JSON.stringify({ company_id: EMPRESA_FORA })}$j$::jsonb)`)).toContain("company_not_found");
  });

  it("funil de outra organização é recusado", () => {
    expect(erroDe(`select public.fn_criar_negocio('${ORG}', '${ATOR}', $j$${NEGOCIO({ pipeline_id: FUNIL_B, stage_id: ETAPA_B })}$j$::jsonb)`)).toContain("stage_pipeline_mismatch");
  });
});

describe("quem pode executar", () => {
  it("só o service_role: anon e authenticated não", () => {
    const sig = "public.fn_criar_negocio(uuid, uuid, jsonb, jsonb, jsonb, jsonb)";
    const pode = (papel: string) => sql(`select has_function_privilege('${papel}', '${sig}', 'execute')::text`).trim();
    expect(pode("anon")).toBe("false");
    expect(pode("authenticated")).toBe("false");
    expect(pode("service_role")).toBe("true");
  });
});
