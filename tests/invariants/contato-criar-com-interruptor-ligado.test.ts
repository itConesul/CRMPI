import { beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql } from "./gov-helpers";

/**
 * CADASTRAR CONTATO COM O INTERRUPTOR DE UNIDADE LIGADO (revisão do #274).
 *
 * `POST /api/v1/contacts` faz INSERT … RETURNING. O RETURNING confere a linha NOVA contra a policy de SELECT, e
 * `tenant_isolation_contacts_select` chamava `fn_can_view_contact(org, id)`, que é `stable` e RELÊ `contacts` pelo id para
 * saber se o atendente criou o contato (o ramo do contato órfão). A função não enxerga a linha inserida pelo próprio
 * comando: o atendente não via o contato que acabava de cadastrar e o insert era recusado. Com o interruptor DESLIGADO o
 * ramo nem roda — por isso só aparece LIGADO.
 *
 * Roda no Postgres descartável do `baseline.sql`. Namespace `0263dddd`.
 */
const ORG = "0263dddd-0000-4000-8000-000000000001";
const AGENTE = "0263dddd-1111-4000-8000-000000000001";
const OUTRO_AGENTE = "0263dddd-1111-4000-8000-000000000002";
const GERENTE = "0263dddd-1111-4000-8000-000000000003";

let n = 0;
/** `returning id`, como a rota: o helper do repositório acrescenta `returning 1`, que não dispara a policy de SELECT. */
function inserirRetornandoId(userId: string, criadoPor: string | null): number {
  n += 1;
  try {
    const out = sql(`
      set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);
      with w as (insert into public.contacts (organization_id, name, source, created_by_user_id)
                 values ('${ORG}', 'Contato 0263d ${n}', 'manual', ${criadoPor ? `'${criadoPor}'` : "null"}) returning id)
      select count(*) from w;
    `);
    return Number(lastLine(out));
  } catch (err) {
    const stderr = (err as { stderr?: Buffer | string }).stderr ?? "";
    if (String(stderr).includes("row-level security")) return 0;
    throw err;
  }
}

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${AGENTE}', 'cc-agente@invariant.test'), ('${OUTRO_AGENTE}', 'cc-agente2@invariant.test'),
      ('${GERENTE}', 'cc-gerente@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG}', 'cc-inv', 'CC Inv', 'CC Inv') on conflict do nothing;
    update public.organizations set settings = jsonb_set(coalesce(settings,'{}'::jsonb), '{unit_access}', '{"enabled": true}'::jsonb) where id = '${ORG}';
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${AGENTE}', '${ORG}', 'agent', now()), ('${OUTRO_AGENTE}', '${ORG}', 'agent', now()),
      ('${GERENTE}', '${ORG}', 'manager', now()) on conflict do nothing;
  `);
});

describe("cadastrar contato com o interruptor LIGADO (INSERT … RETURNING)", () => {
  it("o interruptor está mesmo ligado neste banco", () => {
    expect(sql(`select public.fn_unit_access_on('${ORG}');`)).toMatch(/\bt\b/);
  });

  it("atendente cadastra contato (created_by = ele) e o RETURNING devolve a linha", () => {
    expect(inserirRetornandoId(AGENTE, AGENTE)).toBe(1);
  });

  it("gerente cadastra contato", () => {
    expect(inserirRetornandoId(GERENTE, GERENTE)).toBe(1);
  });

  it("atendente NÃO devolve (RETURNING) contato criado por OUTRA pessoa e órfão: a regra do alcance segue valendo", () => {
    expect(inserirRetornandoId(AGENTE, OUTRO_AGENTE)).toBe(0);
  });

  it("e o atendente continua lendo o que ele mesmo cadastrou, depois do insert", () => {
    const visivel = sql(`
      set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${AGENTE}"}', false);
      select count(*) from public.contacts where organization_id = '${ORG}' and created_by_user_id = '${AGENTE}';
    `);
    expect(Number(lastLine(visivel))).toBeGreaterThanOrEqual(1);
  });
});
