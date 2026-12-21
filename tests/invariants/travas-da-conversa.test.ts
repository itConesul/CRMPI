import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql } from "./gov-helpers";

/**
 * fn_travas_da_conversa (migration 0281; #72, correção B aprovada pelo dono em 2026-12-18).
 *
 * A função é `SECURITY DEFINER` para ler `force_human` e `is_blocked` sem pagar a política de `contacts` por linha. Isso só é
 * seguro porque o ALCANCE é checado no corpo, com a mesma regra de `conversations_select`. O que se guarda aqui:
 *
 * - **recorte por papel**   para cada papel da matriz do piloto (2 unidades, `unit_access` E `department_isolation` ligados) e para
 *                           cada conversa, a função devolve linha SE E SOMENTE SE a RLS de `conversations` deixa a pessoa ver a
 *                           conversa, e os valores são os do contato. O oráculo é a própria RLS, não uma lista escrita à mão.
 * - **a fixture recorta**   o gerente de uma unidade vê menos que o admin (senão "igual" seria tudo contra tudo).
 * - **sem vazamento**       conversa de outra organização, quem não é membro e o `viewer` fora do departamento recebem ZERO linhas
 *                           (nunca `false/false`, que seria um dado).
 * - **superfície**          `anon` e `PUBLIC` sem EXECUTE, `search_path` fixo, `SECURITY DEFINER`; sem sessão de usuário
 *                           (`service_role` puro) não devolve nada.
 * - **sabotagem**           uma cópia SEM a checagem de alcance vaza a conversa invisível: prova que a fixture a pegaria.
 */

const ORG = "b1b10000-0000-4000-8000-000000000001"; // matriz do piloto, os dois controles ligados
const ORG_VIZ = "b1b10000-0000-4000-8000-000000000002";
const SESSAO = (o: string) => `b1b12222-0000-4000-8000-00000000000${o === ORG ? 1 : 2}`;
const U1 = "b1b13333-0000-4000-8000-000000000001";
const U2 = "b1b13333-0000-4000-8000-000000000002";
const D1 = "b1b13333-0000-4000-8000-000000000011";
const D2 = "b1b13333-0000-4000-8000-000000000012";

const GERENTE_U1 = "b1b11111-0000-4000-8000-000000000001";
const GERENTE_U2 = "b1b11111-0000-4000-8000-000000000002";
const GERENTE_DUAS = "b1b11111-0000-4000-8000-000000000003"; // gerente das duas unidades
const ADMIN = "b1b11111-0000-4000-8000-000000000004";
const AGENTE_D1 = "b1b11111-0000-4000-8000-000000000005";
const AGENTE_D2 = "b1b11111-0000-4000-8000-000000000006";
const VIEWER = "b1b11111-0000-4000-8000-000000000007";
const GERENTE_VIZ = "b1b11111-0000-4000-8000-000000000008";
const FORASTEIRO = "b1b11111-0000-4000-8000-000000000009";
const USUARIOS: Array<[string, string | null, string]> = [
  [GERENTE_U1, ORG, "manager"],
  [GERENTE_U2, ORG, "manager"],
  [GERENTE_DUAS, ORG, "manager"],
  [ADMIN, ORG, "admin"],
  [AGENTE_D1, ORG, "agent"],
  [AGENTE_D2, ORG, "agent"],
  [VIEWER, ORG, "viewer"],
  [GERENTE_VIZ, ORG_VIZ, "manager"],
  [FORASTEIRO, null, "viewer"],
];

let seq = 0;
const uuid = (g: string) => `b1b1${g}-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

const COMO = (user: string) => `
  set role authenticated;
  select set_config('request.jwt.claims', '{"sub":"${user}"}', false);`;

interface Conv { id: string; rotulo: string; org: string; forceHuman: boolean; bloqueado: boolean }
const CONVERSAS: Conv[] = [];

function conversa(org: string, rotulo: string, o: { dono?: string; depto?: string; forceHuman?: boolean; bloqueado?: boolean }): void {
  const contato = uuid("4444");
  const conv = uuid("5555");
  sql(`insert into public.contacts (id, organization_id, display_name, force_human, is_blocked)
         values ('${contato}', '${org}', 'Contato ${seq}', ${o.forceHuman ? "true" : "false"}, ${o.bloqueado ? "true" : "false"});
       insert into public.conversations
         (id, organization_id, contact_id, channel_session_id, channel, status, assigned_to_user_id, department_id)
         values ('${conv}', '${org}', '${contato}', '${SESSAO(org)}', 'whatsapp', 'open',
                 ${o.dono ? `'${o.dono}'` : "null"}, ${o.depto ? `'${o.depto}'` : "null"});`);
  CONVERSAS.push({ id: conv, rotulo, org, forceHuman: !!o.forceHuman, bloqueado: !!o.bloqueado });
}

/** O que a função devolve a quem chama, para uma conversa: `null` = zero linhas. */
function travas(user: string, conv: string, funcao = "fn_travas_da_conversa"): { force_human: boolean; is_blocked: boolean } | null {
  const saida = lastLine(
    sql(`${COMO(user)}
      select coalesce((select to_jsonb(t) from public.${funcao}('${conv}'::uuid) t limit 1)::text, 'SEM_LINHA');`),
  );
  return saida === "SEM_LINHA" ? null : JSON.parse(saida);
}

/** O oráculo: a RLS de `conversations` deixa a pessoa ver a conversa? */
function veAConversa(user: string, conv: string): boolean {
  return lastLine(sql(`${COMO(user)} select exists (select 1 from public.conversations where id = '${conv}');`)) === "t";
}

beforeAll(() => {
  sql(`
    delete from public.organizations where id in ('${ORG}', '${ORG_VIZ}');
    delete from auth.users where id in (${USUARIOS.map(([id]) => `'${id}'`).join(",")});
    drop function if exists public.fn_travas_sem_alcance(uuid);
  `);
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name, timezone) values
      ('${ORG}', 'travas-a', 'Travas A', 'Travas A', 'America/Sao_Paulo'),
      ('${ORG_VIZ}', 'travas-b', 'Travas B', 'Travas B', 'America/Sao_Paulo');
    update public.organizations
       set settings = settings || '{"unit_access":{"enabled":true},"department_isolation":{"enabled":true},"visibility_mode":"all"}'::jsonb
     where id = '${ORG}';
    ${USUARIOS.map(([id]) => `insert into auth.users (id, email) values ('${id}', 'trv-${String(id).slice(-4)}@invariant.test');`).join("\n")}
    ${USUARIOS.filter(([, org]) => org)
      .map(([id, org, role]) => `insert into public.user_organizations (user_id, organization_id, role, accepted_at) values ('${id}', '${org}', '${role}', now());`)
      .join("\n")}
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values
      ('${SESSAO(ORG)}', '${ORG}', 'trv-a', '\\x00'::bytea), ('${SESSAO(ORG_VIZ)}', '${ORG_VIZ}', 'trv-b', '\\x00'::bytea);
    insert into public.organization_units (id, organization_id, name) values ('${U1}', '${ORG}', 'Unidade 1'), ('${U2}', '${ORG}', 'Unidade 2');
    insert into public.departments (id, organization_id, name, unit_id) values ('${D1}', '${ORG}', 'Depto 1', '${U1}'), ('${D2}', '${ORG}', 'Depto 2', '${U2}');
    insert into public.manager_units (organization_id, unit_id, user_id)
      values ('${ORG}', '${U1}', '${GERENTE_U1}'), ('${ORG}', '${U2}', '${GERENTE_U2}'),
             ('${ORG}', '${U1}', '${GERENTE_DUAS}'), ('${ORG}', '${U2}', '${GERENTE_DUAS}');
    insert into public.department_members (organization_id, department_id, user_id)
      values ('${ORG}', '${D1}', '${AGENTE_D1}'), ('${ORG}', '${D2}', '${AGENTE_D2}');
  `);

  conversa(ORG, "depto 1, force_human", { depto: D1, forceHuman: true });
  conversa(ORG, "depto 1, livre", { depto: D1 });
  conversa(ORG, "depto 2, bloqueado", { depto: D2, bloqueado: true });
  conversa(ORG, "depto 2, force_human e bloqueado", { depto: D2, forceHuman: true, bloqueado: true });
  conversa(ORG, "sem departamento, force_human", { forceHuman: true });
  conversa(ORG, "sem departamento, livre", {});
  conversa(ORG, "depto 1 com dono do depto 2", { depto: D1, dono: AGENTE_D2, bloqueado: true });
  conversa(ORG_VIZ, "outra organização", { forceHuman: true, bloqueado: true });
});

afterAll(() => {
  sql(`drop function if exists public.fn_travas_sem_alcance(uuid);`);
});

const PAPEIS: Array<[string, string]> = [
  ["gerente da unidade 1", GERENTE_U1],
  ["gerente da unidade 2", GERENTE_U2],
  ["gerente das duas unidades", GERENTE_DUAS],
  ["admin", ADMIN],
  ["agente do departamento 1", AGENTE_D1],
  ["agente do departamento 2", AGENTE_D2],
  ["viewer", VIEWER],
  ["gerente de outra organização", GERENTE_VIZ],
  ["quem não é membro de nenhuma organização", FORASTEIRO],
];

describe("recorte por papel: a função devolve linha se e somente se a RLS deixa ver a conversa", () => {
  for (const [rotulo, user] of PAPEIS) {
    it(`${rotulo}: todas as conversas da fixture`, () => {
      for (const c of CONVERSAS) {
        const dado = travas(user, c.id);
        if (veAConversa(user, c.id)) {
          expect(dado, `${rotulo} vê "${c.rotulo}", a função devia devolver as travas`).toEqual({ force_human: c.forceHuman, is_blocked: c.bloqueado });
        } else {
          expect(dado, `${rotulo} NÃO vê "${c.rotulo}", a função não pode devolver nada`).toBeNull();
        }
      }
    });
  }

  it("a fixture recorta: gerente de uma unidade vê menos que o admin, e o das duas vê o que o admin vê de departamento com unidade", () => {
    const vistas = (user: string) => CONVERSAS.filter((c) => c.org === ORG && travas(user, c.id) !== null).length;
    const admin = vistas(ADMIN);
    expect(admin).toBe(CONVERSAS.filter((c) => c.org === ORG).length);
    expect(vistas(GERENTE_U1)).toBeGreaterThan(0);
    expect(vistas(GERENTE_U1)).toBeLessThan(admin);
    expect(vistas(GERENTE_U2)).toBeLessThan(admin);
    // D-4 (0285): com o acesso por unidade ligado, a conversa sem departamento com unidade é só do admin. O gerente das duas
    // unidades vê exatamente as de departamento com unidade.
    const comUnidade = Number(lastLine(sql(`select count(*) from public.conversations c join public.departments d
      on d.id = c.department_id and d.unit_id is not null where c.organization_id = '${ORG}';`)));
    expect(comUnidade).toBeLessThan(admin);
    expect(vistas(GERENTE_DUAS)).toBe(comUnidade);
  });
});

describe("sem vazamento: o que não se vê não devolve nem false/false", () => {
  it("o gerente da unidade 1 não lê as travas de uma conversa do departamento da unidade 2", () => {
    const alvo = CONVERSAS.find((c) => c.rotulo === "depto 2, bloqueado") as Conv;
    expect(travas(GERENTE_U1, alvo.id)).toBeNull();
    expect(travas(GERENTE_U2, alvo.id)).toEqual({ force_human: false, is_blocked: true });
  });

  it("a organização vizinha não lê a conversa da ORG, nem a ORG a da vizinha", () => {
    const daOrg = CONVERSAS.find((c) => c.rotulo === "depto 1, livre") as Conv;
    const daViz = CONVERSAS.find((c) => c.org === ORG_VIZ) as Conv;
    expect(travas(GERENTE_VIZ, daOrg.id)).toBeNull();
    expect(travas(ADMIN, daViz.id)).toBeNull();
  });

  it("um id que não existe devolve zero linhas, sem erro", () => {
    expect(travas(ADMIN, "b1b1ffff-0000-4000-8000-00000000ffff")).toBeNull();
  });

  it("o service_role sem sessão de usuário não recebe nada (não é porta lateral para o servidor)", () => {
    const alvo = CONVERSAS[0] as Conv;
    const saida = lastLine(
      sql(`set role service_role; select count(*) from public.fn_travas_da_conversa('${alvo.id}'::uuid);`),
    );
    expect(saida).toBe("0");
  });
});

describe("superfície da função", () => {
  const OID = "'public.fn_travas_da_conversa(uuid)'::regprocedure";

  it("anon e PUBLIC não executam; authenticated e service_role sim", () => {
    expect(sql(`select has_function_privilege('anon', ${OID}, 'execute');`)).toBe("f");
    expect(sql(`select has_function_privilege('authenticated', ${OID}, 'execute');`)).toBe("t");
    expect(sql(`select has_function_privilege('service_role', ${OID}, 'execute');`)).toBe("t");
    expect(sql(`select count(*) from information_schema.routine_privileges
                 where routine_name = 'fn_travas_da_conversa' and grantee = 'PUBLIC';`)).toBe("0");
  });

  it("é SECURITY DEFINER com search_path fixo", () => {
    expect(sql(`select prosecdef from pg_proc where oid = ${OID};`)).toBe("t");
    expect(sql(`select coalesce(proconfig::text, '') from pg_proc where oid = ${OID};`)).toMatch(/search_path=public/);
  });

  it("só devolve as duas colunas das travas, nenhuma que identifique o contato", () => {
    expect(sql(`select string_agg(a, ',' order by a) from (select unnest(proargnames) a from pg_proc where oid = ${OID}) x;`))
      .toBe("force_human,is_blocked,p_conversation_id");
  });

  it("o corpo checa o alcance com a regra de conversations_select", () => {
    const corpo = sql(`select pg_get_functiondef(${OID});`);
    expect(corpo).toMatch(/fn_can_view_conversation\s*\(/);
  });
});

describe("sabotagem: a fixture pegaria uma função sem a checagem de alcance", () => {
  it("uma cópia sem `fn_can_view_conversation` vaza a conversa que o gerente da unidade 1 não vê", () => {
    sql(`
      create or replace function public.fn_travas_sem_alcance(p_conversation_id uuid)
      returns table (force_human boolean, is_blocked boolean)
      language sql stable security definer set search_path = public as $f$
        select ct.force_human, ct.is_blocked
          from public.conversations c join public.contacts ct on ct.id = c.contact_id and ct.organization_id = c.organization_id
         where c.id = p_conversation_id;
      $f$;
      grant execute on function public.fn_travas_sem_alcance(uuid) to authenticated;`);
    const alvo = CONVERSAS.find((c) => c.rotulo === "depto 2, bloqueado") as Conv;
    expect(travas(GERENTE_U1, alvo.id, "fn_travas_sem_alcance")).not.toBeNull(); // a sabotada vaza
    expect(travas(GERENTE_U1, alvo.id)).toBeNull(); // a de verdade não
  });
});
