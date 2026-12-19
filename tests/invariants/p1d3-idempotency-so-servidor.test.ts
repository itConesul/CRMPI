import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * P1d-3 DO PILOTO (migration 0280), parte 1: `idempotency_keys` só do servidor (decisão do dono, 2026-12-17).
 *
 * `response_body` guarda a resposta COMPLETA da criação (negócio, contato, empresa). Com a política por organização, todo membro
 * (inclusive o leitor de OUTRA unidade) lia o recibo de quem criou. Agora a sessão não lê nem escreve: sem política permissiva E
 * sem GRANT para `anon`/`authenticated`. Quem acessa é o cliente de serviço (`lib/api/recibo-de-idempotencia.ts`), que filtra a
 * organização do `authz` e o `created_by`.
 *
 * Namespace `0280aaaa`.
 */
const ORG = "0280aaaa-0000-4000-8000-000000000001";
const ADMIN = "0280aaaa-1111-4000-8000-000000000001";
const LEITOR = "0280aaaa-1111-4000-8000-000000000002";
const SEGREDO = "0280-segredo-do-contato-que-so-o-criador-pode-reaver";

/** Roda como `authenticated` com os claims do usuário e devolve o erro (ou `null`). Nunca vaza o que leu. */
function comoSessao(userId: string, comando: string): string | null {
  try {
    sql(`
      set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${userId}","role":"authenticated"}', false);
      ${comando}
    `);
    return null;
  } catch (e) {
    return String((e as Error).message ?? e);
  }
}

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${ADMIN}', 'p1d3-0@invariant.test'), ('${LEITOR}', 'p1d3-1@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values ('${ORG}', 'p1d3-inv', 'P1d3', 'P1d3') on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()), ('${LEITOR}', '${ORG}', 'viewer', now()) on conflict do nothing;
    insert into public.idempotency_keys (organization_id, created_by, key, endpoint, request_hash, response_body, status_code)
      values ('${ORG}', '${ADMIN}', 'k-p1d3', '/api/v1/leads', '\\x00', '{"contato":"${SEGREDO}"}'::jsonb, 201) on conflict do nothing;
  `);
});

describe("P1d-3 · idempotency_keys só do servidor", () => {
  it("a coluna `created_by` existe e é FK para auth.users (`on delete set null`)", () => {
    expect(
      sql(`select count(*) from information_schema.columns where table_schema='public' and table_name='idempotency_keys' and column_name='created_by'`),
    ).toMatch(/1/);
    const fk = sql(`select confdeltype from pg_constraint where conrelid='public.idempotency_keys'::regclass and contype='f'
                      and confrelid='auth.users'::regclass`);
    expect(fk).toMatch(/n/); // `n` = SET NULL
  });

  it("nenhuma política PERMISSIVA da tabela alcança `anon`, `authenticated` ou `public`", () => {
    const n = sql(`select count(*) from pg_policies where schemaname='public' and tablename='idempotency_keys' and permissive='PERMISSIVE'
                     and (roles && array['anon','authenticated','public']::name[])`);
    expect(n.trim().split("\n").pop()).toBe("0");
  });

  it("a política restritiva da criação de organização (0219) continua lá, como segunda trava", () => {
    const n = sql(`select count(*) from pg_policies where schemaname='public' and tablename='idempotency_keys'
                     and policyname='idempotency_platform_creation_server_only' and permissive='RESTRICTIVE'`);
    expect(n.trim().split("\n").pop()).toBe("1");
  });

  it("`anon` e `authenticated` não têm privilégio nenhum na tabela; o `service_role` tem", () => {
    for (const papel of ["anon", "authenticated"]) {
      for (const priv of ["select", "insert", "update", "delete"]) {
        const tem = sql(`select has_table_privilege('${papel}', 'public.idempotency_keys', '${priv}')`).trim().split("\n").pop();
        expect(tem, `${papel} ${priv}`).toBe("f");
      }
    }
    for (const priv of ["select", "insert", "update", "delete"]) {
      expect(sql(`select has_table_privilege('service_role', 'public.idempotency_keys', '${priv}')`).trim().split("\n").pop()).toBe("t");
    }
  });

  it("nem o ADMIN da organização lê o recibo pela sessão: permission denied, e o segredo não aparece", () => {
    for (const quem of [ADMIN, LEITOR]) {
      const erro = comoSessao(quem, `select response_body from public.idempotency_keys where organization_id='${ORG}';`);
      expect(erro, `quem=${quem}`).toMatch(/permission denied/i);
      expect(erro ?? "").not.toContain(SEGREDO);
    }
  });

  it("a sessão não escreve na tabela (nem a própria chave)", () => {
    const erro = comoSessao(
      LEITOR,
      `insert into public.idempotency_keys (organization_id, created_by, key, endpoint, request_hash, response_body, status_code)
         values ('${ORG}', '${LEITOR}', 'k-forjada', '/api/v1/leads', '\\x00', '{}'::jsonb, 201);`,
    );
    expect(erro).toMatch(/permission denied/i);
    const apagou = comoSessao(ADMIN, `delete from public.idempotency_keys where organization_id='${ORG}';`);
    expect(apagou).toMatch(/permission denied/i);
  });

  it("o servidor (service_role) lê o recibo, filtrando organização e quem criou", () => {
    const out = sql(`
      set role service_role;
      select count(*) from public.idempotency_keys where organization_id='${ORG}' and created_by='${ADMIN}' and key='k-p1d3';
    `);
    expect(out.trim().split("\n").pop()).toBe("1");
    const outro = sql(`
      set role service_role;
      select count(*) from public.idempotency_keys where organization_id='${ORG}' and created_by='${LEITOR}' and key='k-p1d3';
    `);
    expect(outro.trim().split("\n").pop()).toBe("0");
  });

  it("o recibo some junto com o usuário sem perder a linha: `created_by` vira NULL, nunca reproduz", () => {
    sql(`
      insert into auth.users (id, email) values ('0280aaaa-1111-4000-8000-0000000000ff', 'p1d3-ff@invariant.test') on conflict do nothing;
      insert into public.idempotency_keys (organization_id, created_by, key, endpoint, request_hash, response_body, status_code)
        values ('${ORG}', '0280aaaa-1111-4000-8000-0000000000ff', 'k-orfa', '/api/v1/leads', '\\x00', '{}'::jsonb, 201) on conflict do nothing;
      delete from auth.users where id = '0280aaaa-1111-4000-8000-0000000000ff';
    `);
    const orfa = sql(`select count(*) from public.idempotency_keys where organization_id='${ORG}' and key='k-orfa' and created_by is null`);
    expect(orfa.trim().split("\n").pop()).toBe("1");
  });
});

it("guarda um recibo para cada criador e recusa a repetição de cada um", () => {
  const resultado = sql(`
    begin;
    insert into public.idempotency_keys (organization_id, created_by, key, endpoint, request_hash, response_body, status_code)
      values ('${ORG}', '${ADMIN}', 'k-compartilhada', '/api/v1/leads', decode('00', 'hex'), '{"dono":"admin"}', 201),
             ('${ORG}', '${LEITOR}', 'k-compartilhada', '/api/v1/leads', decode('00', 'hex'), '{"dono":"leitor"}', 201);
    do $$
    declare
      autor uuid;
    begin
      foreach autor in array array['${ADMIN}'::uuid, '${LEITOR}'::uuid] loop
        begin
          insert into public.idempotency_keys (organization_id, created_by, key, endpoint, request_hash, response_body, status_code)
            values ('${ORG}', autor, 'k-compartilhada', '/api/v1/leads', decode('00', 'hex'), '{"dono":"duplicado"}', 201);
          raise exception 'segunda gravação deveria colidir para %', autor;
        exception when unique_violation then
          null;
        end;
      end loop;
    end $$;
    select response_body->>'dono' from public.idempotency_keys
      where organization_id = '${ORG}' and key = 'k-compartilhada' and endpoint = '/api/v1/leads'
      order by created_by;
    rollback;
  `);
  expect(resultado.split("\n").filter((linha) => linha === "admin" || linha === "leitor")).toEqual(["admin", "leitor"]);
});

it("mantém um único recibo de envio WhatsApp via MCP por organização e chave", () => {
  const resultado = sql(`
    begin;
    insert into public.idempotency_keys (organization_id, key, endpoint, request_hash, response_body, status_code)
      values ('${ORG}', 'retry-mcp', 'mcp:crm_send_whatsapp_message', decode('00', 'hex'), '{"message_id":"original"}', 200),
             ('${ORG}', 'retry-mcp', 'mcp:crm_send_whatsapp_message', decode('00', 'hex'), '{"message_id":"duplicada"}', 200)
      on conflict do nothing;
    select response_body->>'message_id' from public.idempotency_keys
      where organization_id = '${ORG}' and key = 'retry-mcp' and endpoint = 'mcp:crm_send_whatsapp_message';
    rollback;
  `);
  expect(resultado.split("\n").filter((linha) => linha === "original" || linha === "duplicada")).toEqual(["original"]);
});
