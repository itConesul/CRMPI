import { beforeAll, describe, expect, it } from "vitest";

import { countAs, sql } from "./gov-helpers";

/**
 * A TROCA DA LISTA DE ACESSO É ATÔMICA (revisão do #271; `fn_substituir_vinculos_acesso`, migration 0261).
 *
 * A rota fazia o insert dos que entram e o delete dos que saem em chamadas separadas: se uma falhasse depois da outra,
 * ficava metade da lista. Agora é uma função só, numa transação. Roda no Postgres descartável do `baseline.sql`.
 * Sob prova: (1) troca completa; (2) uma entrada recusada pela FK desfaz TAMBÉM a saída (nada muda); (3) a RLS de escrita
 * segue valendo (a função é SECURITY INVOKER: agent não troca); (4) `anon` não executa; (5) modo inventado é recusado.
 *
 * Namespace `0261cccc`: os arquivos rodam em paralelo no mesmo container.
 */
const ORG = "0261cccc-0000-4000-8000-000000000001";
const ORG_X = "0261cccc-0000-4000-8000-000000000002";
const ADMIN = "0261cccc-1111-4000-8000-000000000001";
const AGENT = "0261cccc-1111-4000-8000-000000000002";
const U1 = "0261cccc-1111-4000-8000-000000000003";
const U2 = "0261cccc-1111-4000-8000-000000000004";
const FORASTEIRO = "0261cccc-1111-4000-8000-000000000005"; // membro de OUTRA organização
const PIPE = "0261cccc-7777-4000-8000-000000000001";

const chamar = (quem: string, ids: string[], modo = "funil_pessoas") => `
  set role authenticated;
  select set_config('request.jwt.claims', '{"sub":"${quem}"}', false);
  select public.fn_substituir_vinculos_acesso('${ORG}', '${modo}', '${PIPE}',
    array[${ids.map((i) => `'${i}'::uuid`).join(",")}]::uuid[], '${quem}');
`;

function falhaCom(script: string): string {
  try {
    sql(script);
  } catch (e) {
    const err = e as { stderr?: Buffer | string; message?: string };
    return String(err.stderr ?? "") + String(err.message ?? "");
  }
  throw new Error(`o comando passou — a trava não existe:\n${script}`);
}

const acessos = () => Number(sql(`select count(*) from public.user_pipeline_access where pipeline_id = '${PIPE}';`).trim().split("\n").pop());
const tem = (u: string) =>
  Number(sql(`select count(*) from public.user_pipeline_access where pipeline_id = '${PIPE}' and user_id = '${u}';`).trim().split("\n").pop()) === 1;

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${ADMIN}', 'atom-admin@invariant.test'), ('${AGENT}', 'atom-agent@invariant.test'),
      ('${U1}', 'atom-u1@invariant.test'), ('${U2}', 'atom-u2@invariant.test'), ('${FORASTEIRO}', 'atom-x@invariant.test')
      on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG}', 'atom-inv', 'Atom Inv', 'Atom Inv'), ('${ORG_X}', 'atom-inv-x', 'Atom X', 'Atom X') on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${AGENT}', '${ORG}', 'agent', now()),
      ('${U1}', '${ORG}', 'agent', now()), ('${U2}', '${ORG}', 'agent', now()),
      ('${FORASTEIRO}', '${ORG_X}', 'agent', now()) on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug) values
      ('${PIPE}', '${ORG}', 'Funil Atom', 'funil-atom') on conflict do nothing;
    delete from public.user_pipeline_access where pipeline_id = '${PIPE}';
    insert into public.user_pipeline_access (organization_id, pipeline_id, user_id, granted_by)
      values ('${ORG}', '${PIPE}', '${U1}', '${ADMIN}');
  `);
});

describe("fn_substituir_vinculos_acesso", () => {
  it("admin troca: entra U2, sai U1, numa chamada só", () => {
    sql(chamar(ADMIN, [U2]));
    expect(tem(U2)).toBe(true);
    expect(tem(U1)).toBe(false);
    expect(acessos()).toBe(1);
  });

  it("entrada recusada pela FK desfaz TAMBÉM a saída: a lista fica como estava", () => {
    // U2 está dentro; pede [FORASTEIRO] (de outra organização): a FK composta recusa o insert.
    const err = falhaCom(chamar(ADMIN, [FORASTEIRO]));
    expect(err).toMatch(/foreign key|violates/i);
    expect(tem(U2)).toBe(true); // a saída de U2 NÃO aconteceu
    expect(tem(FORASTEIRO)).toBe(false);
    expect(acessos()).toBe(1);
  });

  it("a RLS de escrita vale (SECURITY INVOKER): agent não troca nada", () => {
    falhaCom(chamar(AGENT, [U1]));
    expect(tem(U2)).toBe(true);
    expect(tem(U1)).toBe(false);
    // e o agent segue sem ler a lista de outros (a policy de leitura é a mesma de sempre)
    expect(countAs(AGENT, `select count(*) from public.user_pipeline_access where pipeline_id = '${PIPE}'`)).toBe(0);
  });

  it("anon não executa", () => {
    falhaCom(`set role anon; select public.fn_substituir_vinculos_acesso('${ORG}', 'funil_pessoas', '${PIPE}', array[]::uuid[], '${ADMIN}');`);
  });

  it("modo fora da lista fechada é recusado", () => {
    expect(falhaCom(chamar(ADMIN, [U2], "tabela_qualquer"))).toContain("modo_de_vinculo_invalido");
  });
});
