import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * O ISOLAMENTO POR DEPARTAMENTO NÃO SE DESLIGA POR BAIXO DO ACESSO POR UNIDADE (revisão do #276).
 *
 * Ligar a unidade exige o setor ligado (Q-1, na rota). Desligar o setor com a unidade ligada deixaria a regra de unidade
 * sem o degrau de baixo, então o banco recusa a TRANSIÇÃO: `department_isolation.enabled` de `true` para não-`true` com
 * `unit_access.enabled` ainda `true`. Desligar os dois de uma vez, ou só a unidade, ou mexer em outra chave, segue livre.
 * Roda no Postgres descartável do `baseline.sql`. Namespace `0266dddd`.
 */
const ORG = "0266dddd-0000-4000-8000-000000000001";

function falhaCom(script: string): string {
  try {
    sql(script);
  } catch (e) {
    const err = e as { stderr?: Buffer | string; message?: string };
    return String(err.stderr ?? "") + String(err.message ?? "");
  }
  throw new Error(`o comando passou — a trava não existe:\n${script}`);
}
const definir = (settings: string) => `update public.organizations set settings = '${settings}'::jsonb where id = '${ORG}';`;

beforeAll(() => {
  sql(`insert into public.organizations (id, slug, legal_name, display_name) values ('${ORG}', 'iso-sob-un', 'Iso', 'Iso') on conflict do nothing;`);
});

describe("trava: setor não se desliga com a unidade ligada", () => {
  it("com os dois ligados, desligar SÓ o setor é recusado", () => {
    sql(definir('{"department_isolation":{"enabled":true},"unit_access":{"enabled":true}}'));
    expect(falhaCom(definir('{"department_isolation":{"enabled":false},"unit_access":{"enabled":true}}'))).toContain(
      "department_isolation_required_by_unit_access",
    );
    expect(falhaCom(definir('{"unit_access":{"enabled":true}}'))).toContain("department_isolation_required_by_unit_access");
  });

  it("desligar os DOIS de uma vez é permitido", () => {
    sql(definir('{"department_isolation":{"enabled":true},"unit_access":{"enabled":true}}'));
    sql(definir('{"department_isolation":{"enabled":false},"unit_access":{"enabled":false}}'));
  });

  it("desligar só a unidade é permitido, e depois o setor também", () => {
    sql(definir('{"department_isolation":{"enabled":true},"unit_access":{"enabled":true}}'));
    sql(definir('{"department_isolation":{"enabled":true},"unit_access":{"enabled":false}}'));
    sql(definir('{"department_isolation":{"enabled":false},"unit_access":{"enabled":false}}'));
  });

  it("mexer em OUTRA chave com os dois ligados não é afetado", () => {
    sql(definir('{"department_isolation":{"enabled":true},"unit_access":{"enabled":true}}'));
    sql(definir('{"department_isolation":{"enabled":true},"unit_access":{"enabled":true},"routing":{"x":1}}'));
  });

  it("organização que já estava 'quebrada' (unidade ligada, setor desligado) segue editável: a trava é de TRANSIÇÃO", () => {
    sql(definir('{}')); // ponto de partida limpo: os casos acima deixam os dois ligados
    sql(definir('{"unit_access":{"enabled":true}}'));
    sql(definir('{"unit_access":{"enabled":true},"routing":{"x":2}}'));
  });
});
