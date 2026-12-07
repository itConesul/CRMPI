import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * O NÚMERO PERTENCE A UM DEPARTAMENTO E A CONVERSA NOVA HERDA (spec 263, PR2, migration 0260; cumpre a #135).
 *
 * Roda no Postgres descartável do `baseline.sql`. Sob prova (Q-12):
 *  1. A conversa NASCE com o departamento do número (CA-6); número sem departamento nasce sem setor, como hoje.
 *  2. Conversa que já existe NÃO muda quando o número troca de departamento (o `do update` não toca a coluna), nem
 *     quando a função é chamada de novo para a mesma conversa.
 *  3. A integridade é constraint: o número não liga a departamento de OUTRA organização; apagar departamento com
 *     número falha (NO ACTION).
 *
 * Namespace pela migration (`0260aaaa`/`0260bbbb`): os arquivos de invariante rodam em paralelo no mesmo container.
 */
const ORG_A = "0260aaaa-0000-4000-8000-000000000001";
const ORG_B = "0260bbbb-0000-4000-8000-000000000002";
const DEPT_A = "0260aaaa-4444-4000-8000-000000000001";
const DEPT_A2 = "0260aaaa-4444-4000-8000-000000000002";
const DEPT_B = "0260bbbb-4444-4000-8000-000000000001";
const SESSAO_COM = "0260aaaa-5555-4000-8000-000000000001";
const SESSAO_SEM = "0260aaaa-5555-4000-8000-000000000002";
const C1 = "0260aaaa-3333-4000-8000-000000000001";
const C2 = "0260aaaa-3333-4000-8000-000000000002";
const C3 = "0260aaaa-3333-4000-8000-000000000003";

function falhaCom(script: string): string {
  try {
    sql(script);
  } catch (e) {
    const err = e as { stderr?: Buffer | string; message?: string };
    return String(err.stderr ?? "") + String(err.message ?? "");
  }
  throw new Error(`o comando passou — a trava não existe neste banco:\n${script}`);
}

const conversa = (contato: string, sessao: string) =>
  sql(`select public.fn_upsert_wa_conversation('${ORG_A}', '${contato}', '${sessao}')::text`);
const setorDa = (id: string) => sql(`select coalesce(department_id::text, 'nulo') from public.conversations where id = '${id}'`);

beforeAll(() => {
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG_A}', 'numdep-a', 'Num Dep A', 'Num Dep A'),
      ('${ORG_B}', 'numdep-b', 'Num Dep B', 'Num Dep B') on conflict do nothing;
    insert into public.departments (id, organization_id, name) values
      ('${DEPT_A}', '${ORG_A}', 'Comercial'), ('${DEPT_A2}', '${ORG_A}', 'Cobrança'), ('${DEPT_B}', '${ORG_B}', 'Comercial')
      on conflict do nothing;
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted, department_id) values
      ('${SESSAO_COM}', '${ORG_A}', 'numdep-com', decode('00', 'hex'), '${DEPT_A}'),
      ('${SESSAO_SEM}', '${ORG_A}', 'numdep-sem', decode('00', 'hex'), null) on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name) values
      ('${C1}', '${ORG_A}', 'Cliente 1'), ('${C2}', '${ORG_A}', 'Cliente 2'), ('${C3}', '${ORG_A}', 'Cliente 3')
      on conflict do nothing;
  `);
});

describe("0260 · a conversa nasce com o departamento do número", () => {
  it("número com departamento: a conversa nova nasce nesse departamento", () => {
    expect(setorDa(conversa(C1, SESSAO_COM))).toBe(DEPT_A);
  });

  it("número sem departamento: a conversa nasce sem setor, como hoje", () => {
    expect(setorDa(conversa(C2, SESSAO_SEM))).toBe("nulo");
  });
});

describe("0260 · conversa existente não muda sozinha", () => {
  it("trocar o departamento do número não move a conversa que já existe", () => {
    const antes = conversa(C3, SESSAO_COM);
    expect(setorDa(antes)).toBe(DEPT_A);
    sql(`update public.channel_sessions set department_id = '${DEPT_A2}' where id = '${SESSAO_COM}'`);
    const depois = conversa(C3, SESSAO_COM);
    expect(depois).toBe(antes);
    expect(setorDa(depois)).toBe(DEPT_A);
  });

  it("e a conversa NOVA, depois da troca, já nasce no departamento novo", () => {
    sql(`insert into public.contacts (id, organization_id, display_name) values ('0260aaaa-3333-4000-8000-000000000004', '${ORG_A}', 'Cliente 4') on conflict do nothing`);
    expect(setorDa(conversa("0260aaaa-3333-4000-8000-000000000004", SESSAO_COM))).toBe(DEPT_A2);
  });
});

describe("0260 · a integridade é constraint", () => {
  it("o número não liga a departamento de OUTRA organização", () => {
    expect(falhaCom(`update public.channel_sessions set department_id = '${DEPT_B}' where id = '${SESSAO_SEM}'`))
      .toMatch(/channel_sessions_department_fk/);
  });

  it("departamento com número não se apaga (NO ACTION) e o número fica", () => {
    // Setor SÓ com número (sem conversa), para a recusa vir da FK do número e não da das conversas.
    const solo = "0260aaaa-4444-4000-8000-0000000000aa";
    sql(`insert into public.departments (id, organization_id, name) values ('${solo}', '${ORG_A}', 'So numero') on conflict do nothing;
         update public.channel_sessions set department_id = '${solo}' where id = '${SESSAO_SEM}'`);
    expect(falhaCom(`delete from public.departments where id = '${solo}'`)).toMatch(/channel_sessions_department_fk/);
    expect(sql(`select department_id::text from public.channel_sessions where id = '${SESSAO_SEM}'`)).toBe(solo);
  });

  it("a função continua fechada: sem EXECUTE para anon, authenticated e public", () => {
    expect(
      sql(`select has_function_privilege('anon', 'public.fn_upsert_wa_conversation(uuid,uuid,uuid)', 'execute')::text
              || has_function_privilege('authenticated', 'public.fn_upsert_wa_conversation(uuid,uuid,uuid)', 'execute')::text`),
    ).toBe("falsefalse");
  });
});
