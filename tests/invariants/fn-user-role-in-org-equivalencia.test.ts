import { describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * fn_user_role_in_org — o corpo novo (migration 0272, #332) devolve EXATAMENTE o que o antigo devolvia.
 *
 * ## Por que existe
 *
 * A 0272 troca só o corpo da função que a RLS chama por linha (`offset 0` + atalho que só chama `fn_support_context()`
 * quando há sessão de suporte aberta). Função de papel é o coração do acesso: se ela passar a devolver outro valor para
 * alguém, essa pessoa ganha ou perde acesso sem ninguém ter mudado nada. A aprovação do dono (#72, 2026-12-15) pede a
 * comparação antes × depois para viewer, agent, manager, admin, membro revogado e sessão de suporte.
 *
 * ## Como a comparação é feita
 *
 * O corpo ANTIGO é recriado aqui, literal, como `fn_user_role_in_org_antiga` (dentro de uma transação que termina em
 * `rollback`). Cada cenário monta o estado, chama as duas com os mesmos claims e exige igualdade. O teste não confia em
 * um valor esperado escrito à mão: confia na função que existia.
 *
 * Também prova que o ATALHO é de fato tomado: sem sessão de suporte aberta, `fn_support_context()` não roda.
 */

const ORG = "72720000-0000-4000-8000-000000000001";
const OUTRA = "72720000-0000-4000-8000-000000000002";
const SEM_MEMBRO = "72720000-0000-4000-8000-000000000003";
const U = {
  viewer: "72721111-0000-4000-8000-000000000001",
  agent: "72721111-0000-4000-8000-000000000002",
  manager: "72721111-0000-4000-8000-000000000003",
  admin: "72721111-0000-4000-8000-000000000004",
  revogado: "72721111-0000-4000-8000-000000000005",
  estranho: "72721111-0000-4000-8000-000000000006", // sem membership em nenhuma org
  suporte: "72721111-0000-4000-8000-000000000007", // platform admin, membro só da ORG
};
const SESSAO = "72722222-0000-4000-8000-000000000001";
const OUTRA_SESSAO = "72722222-0000-4000-8000-000000000002";

const ANTIGA = `
create function public.fn_user_role_in_org_antiga(p_org uuid)
returns text language sql stable security definer set search_path = public as $f$
 select case when s->>'status'='active' and (s->>'organization_id')::uuid=p_org
 then case when s->>'access_mode'='full' then 'admin' else 'viewer' end
 else (select role from public.user_organizations where user_id=auth.uid() and organization_id=p_org and revoked_at is null limit 1) end
 from (select public.fn_support_context() s) c;
$f$;`;

const SEED = `
begin;
${ANTIGA}
insert into auth.users(id,email) values
  ${Object.values(U).map((id, i) => `('${id}','inv72-${i}@invariant.test')`).join(",\n  ")};
insert into auth.sessions(id,user_id,aal) values ('${SESSAO}','${U.suporte}','aal1'),('${OUTRA_SESSAO}','${U.suporte}','aal1');
insert into organizations(id,slug,display_name,legal_name) values
  ('${ORG}','inv72-a','A','A'),('${OUTRA}','inv72-b','B','B'),('${SEM_MEMBRO}','inv72-c','C','C');
insert into user_organizations(organization_id,user_id,role,accepted_at,revoked_at) values
  ('${ORG}','${U.viewer}','viewer',now(),null),
  ('${ORG}','${U.agent}','agent',now(),null),
  ('${ORG}','${U.manager}','manager',now(),null),
  ('${ORG}','${U.admin}','admin',now(),null),
  ('${ORG}','${U.revogado}','agent',now(),now()),
  ('${ORG}','${U.suporte}','agent',now(),null);
insert into platform_admins(user_id,granted_by,scope,mfa_required,reason)
  values ('${U.suporte}','${U.suporte}','full',false,'invariante 0272');`;

const claims = (user: string, sessao?: string) =>
  `select set_config('request.jwt.claims','{"sub":"${user}"${sessao ? `,"session_id":"${sessao}"` : ""},"aal":"aal1"}',true);`;

/** Compara as duas funções para o usuário em TODAS as organizações (a dele, a outra, a sem membro, e uma inexistente). */
const compara = (user: string, sessao?: string) => `
${claims(user, sessao)}
do $$ declare o uuid; novo text; antigo text; begin
  foreach o in array array['${ORG}','${OUTRA}','${SEM_MEMBRO}','72720000-0000-4000-8000-0000000000ff']::uuid[] loop
    novo := public.fn_user_role_in_org(o); antigo := public.fn_user_role_in_org_antiga(o);
    if novo is distinct from antigo then
      raise exception 'divergiu em %: novo=% antigo=%', o, novo, antigo;
    end if;
  end loop;
end $$;`;

const abrirSuporte = (modo: string) =>
  `select fn_start_support('${U.suporte}','${SESSAO}','${OUTRA}','${ORG}','${modo}',3600);`;

/** Devolve o papel novo, como o usuário, para provar que a comparação não é vazia (null == null). */
const papel = (user: string, org: string, sessao?: string) => `${claims(user, sessao)} select public.fn_user_role_in_org('${org}');`;

/** Roda o cenário e devolve a saída SEM o `ROLLBACK` final: a última linha é o resultado da última consulta (papel nulo = linha vazia). */
function prova(corpo: string): string {
  const linhas = sql(`${SEED}\n${corpo}\nrollback;`).split("\n");
  if (linhas.pop() !== "ROLLBACK") throw new Error("o cenário não terminou em ROLLBACK");
  return linhas.join("\n");
}

describe("fn_user_role_in_org: corpo novo == corpo antigo (migration 0272)", () => {
  for (const [nome, esperado] of [
    ["viewer", "viewer"],
    ["agent", "agent"],
    ["manager", "manager"],
    ["admin", "admin"],
  ] as const) {
    it(`${nome}: mesmo papel que antes (e o papel certo)`, () => {
      const out = prova(`${compara(U[nome])} ${papel(U[nome], ORG)}`);
      expect(out.split("\n").pop()).toBe(esperado);
    });
  }

  it("membro revogado: sem papel, igual a antes", () => {
    const out = prova(`${compara(U.revogado)} ${papel(U.revogado, ORG)}`);
    expect(out.split("\n").pop()).toBe("");
  });

  it("quem não é membro de nada: sem papel, igual a antes", () => {
    const out = prova(`${compara(U.estranho)} ${papel(U.estranho, ORG)}`);
    expect(out.split("\n").pop()).toBe("");
  });

  it("sem claims (anon): sem papel, igual a antes", () => {
    const out = prova(`select set_config('request.jwt.claims','',true);
      do $$ begin if public.fn_user_role_in_org('${ORG}') is distinct from public.fn_user_role_in_org_antiga('${ORG}')
      then raise exception 'divergiu sem claims'; end if; end $$; select public.fn_user_role_in_org('${ORG}');`);
    expect(out.split("\n").pop()).toBe("");
  });

  it("sessão de suporte FULL na org alheia: admin lá, e a org própria segue com o papel de membro", () => {
    const sobreOutra = prova(`${abrirSuporte("full")} ${compara(U.suporte, SESSAO)} ${papel(U.suporte, OUTRA, SESSAO)}`);
    expect(sobreOutra.split("\n").pop()).toBe("admin");
    const propria = prova(`${abrirSuporte("full")} ${compara(U.suporte, SESSAO)} ${papel(U.suporte, ORG, SESSAO)}`);
    expect(propria.split("\n").pop()).toBe("agent");
  });

  it("sessão de suporte READONLY na org alheia: viewer lá", () => {
    const out = prova(`${abrirSuporte("support_readonly")} ${compara(U.suporte, SESSAO)} ${papel(U.suporte, OUTRA, SESSAO)}`);
    expect(out.split("\n").pop()).toBe("viewer");
  });

  it("OUTRA sessão de login do mesmo ator não herda o suporte", () => {
    const out = prova(`${abrirSuporte("full")} ${compara(U.suporte, OUTRA_SESSAO)} ${papel(U.suporte, OUTRA, OUTRA_SESSAO)}`);
    expect(out.split("\n").pop()).toBe("");
  });

  it("sessão de suporte EXPIRADA: sem papel na org alheia, igual a antes", () => {
    const out = prova(`${abrirSuporte("full")}
      update platform_support_sessions set expires_at = now() - interval '1 second';
      ${compara(U.suporte, SESSAO)} ${papel(U.suporte, OUTRA, SESSAO)}`);
    expect(out.split("\n").pop()).toBe("");
  });

  it("platform admin REVOGADO no meio da sessão: sem papel na org alheia, igual a antes", () => {
    const out = prova(`${abrirSuporte("full")}
      update platform_admins set revoked_at = now() where user_id = '${U.suporte}';
      ${compara(U.suporte, SESSAO)} ${papel(U.suporte, OUTRA, SESSAO)}`);
    expect(out.split("\n").pop()).toBe("");
  });

  it("sessão ENCERRADA (ended_at): volta ao papel de membro, igual a antes", () => {
    const out = prova(`${abrirSuporte("full")} select fn_end_support('${U.suporte}','${SESSAO}');
      ${compara(U.suporte, SESSAO)} ${papel(U.suporte, ORG, SESSAO)}`);
    expect(out.split("\n").pop()).toBe("agent");
  });

  it("o atalho é tomado: sem sessão de suporte aberta, fn_support_context() não é chamada", () => {
    // Sabotagem do próprio teste: troca fn_support_context por uma que falha. Se o atalho existe, quem não tem sessão
    // aberta nunca a chama e a função de papel responde; com o corpo antigo, isto estouraria.
    const out = prova(`${claims(U.manager)}
      create or replace function public.fn_support_context() returns jsonb language plpgsql as $g$
      begin raise exception 'fn_support_context foi chamada sem sessão aberta'; end $g$;
      select public.fn_user_role_in_org('${ORG}');`);
    expect(out.split("\n").pop()).toBe("manager");
  });

  it("a assinatura e os grants não mudaram: anon não executa, authenticated e service_role sim", () => {
    const out = sql(`select
      has_function_privilege('anon','public.fn_user_role_in_org(uuid)','execute'),
      has_function_privilege('authenticated','public.fn_user_role_in_org(uuid)','execute'),
      has_function_privilege('service_role','public.fn_user_role_in_org(uuid)','execute'),
      (select prosecdef from pg_proc where oid='public.fn_user_role_in_org(uuid)'::regprocedure);`);
    expect(out).toBe("f|t|t|t");
  });
});
