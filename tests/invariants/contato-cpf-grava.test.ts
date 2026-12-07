import { beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql } from "./gov-helpers";

/**
 * CPF DO CONTATO (spec 264, P2), contra o Postgres que nasce do `baseline.sql` SEM nenhuma RPC manual.
 *
 * O defeito que este arquivo vigia: o código chamava `encrypt_cpf`, que nunca existiu no banco; sem ela
 * só o hash era gravado, e o CHECK `contacts_cpf_consistency` recusava a linha. A cifra agora é feita
 * pela aplicação (`lib/contacts/cpf.ts`, provada em `cpf.test.ts`), então o banco só precisa:
 *
 *   1. NÃO ter `encrypt_cpf`/`decrypt_cpf` (a chave não mora aqui — se alguém criar, é decisão nova);
 *   2. aceitar hash + cifrado juntos e recusar só um dos dois;
 *   3. impor o CPF único por organização entre contatos VIVOS, e deixar o mesmo CPF em outra organização;
 *   4. zerar os dois na anonimização.
 */

const ORG_A = "264aaaaa-0000-4000-8000-000000000001";
const ORG_B = "264bbbbb-0000-4000-8000-000000000002";
const HASH_1 = "a".repeat(64);
const HASH_2 = "b".repeat(64);
const CIFRADO = String.fromCharCode(92) + "x01" + "00".repeat(40); // bytea hexadecimal; o conteúdo não importa ao banco
const id = (n: number) => `264aaaaa-4444-4000-8000-${String(n).padStart(12, "0")}`;

function falhaCom(script: string): string {
  try {
    sql(script);
  } catch (e) {
    const err = e as { stderr?: Buffer | string; message?: string };
    return String(err.stderr ?? "") + String(err.message ?? "");
  }
  throw new Error(`o comando passou — a trava não existe neste banco:\n${script}`);
}

beforeAll(() => {
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG_A}', 'cpf-inv-a', 'CPF Inv A', 'CPF Inv A'),
      ('${ORG_B}', 'cpf-inv-b', 'CPF Inv B', 'CPF Inv B')
      on conflict do nothing;
  `);
});

describe("a cifra mora na aplicação, não no banco", () => {
  it("não existe encrypt_cpf nem decrypt_cpf (a chave não entra no banco)", () => {
    const n = lastLine(sql(`select count(*) from pg_proc where proname in ('encrypt_cpf','decrypt_cpf');`));
    expect(Number(n)).toBe(0);
  });
});

describe("hash e cifrado andam juntos", () => {
  it("os dois preenchidos: grava", () => {
    sql(`insert into public.contacts (id, organization_id, display_name, cpf_hash, cpf_encrypted)
         values ('${id(1)}', '${ORG_A}', 'CPF ok', '${HASH_1}', '${CIFRADO}');`);
    expect(lastLine(sql(`select (cpf_encrypted is not null)::text from public.contacts where id='${id(1)}';`))).toBe("true");
  });

  it("só o hash (o que o código antigo gravava): o CHECK recusa", () => {
    const erro = falhaCom(`insert into public.contacts (id, organization_id, display_name, cpf_hash)
                           values ('${id(2)}', '${ORG_A}', 'so hash', '${HASH_2}');`);
    expect(erro).toContain("contacts_cpf_consistency");
  });

  it("só o cifrado: o CHECK recusa", () => {
    const erro = falhaCom(`insert into public.contacts (id, organization_id, display_name, cpf_encrypted)
                           values ('${id(3)}', '${ORG_A}', 'so cifrado', '${CIFRADO}');`);
    expect(erro).toContain("contacts_cpf_consistency");
  });
});

describe("CPF único por organização, entre contatos vivos", () => {
  it("o mesmo CPF na MESMA organização: o índice recusa", () => {
    const erro = falhaCom(`insert into public.contacts (id, organization_id, display_name, cpf_hash, cpf_encrypted)
                           values ('${id(4)}', '${ORG_A}', 'repetido', '${HASH_1}', '${CIFRADO}');`);
    expect(erro).toContain("uniq_contacts_org_cpf");
  });

  it("o mesmo CPF em OUTRA organização: passa (o isolamento é por organização)", () => {
    sql(`insert into public.contacts (id, organization_id, display_name, cpf_hash, cpf_encrypted)
         values ('264bbbbb-4444-4000-8000-000000000001', '${ORG_B}', 'outra org', '${HASH_1}', '${CIFRADO}');`);
    expect(
      lastLine(sql(`select count(*) from public.contacts where cpf_hash='${HASH_1}';`)),
    ).toBe("2");
  });

  it("contato mesclado (lápide) libera o CPF para o vencedor", () => {
    sql(`insert into public.contacts (id, organization_id, display_name) values ('${id(5)}', '${ORG_A}', 'vencedor');
         update public.contacts set is_merged_into = '${id(5)}' where id = '${id(1)}';
         insert into public.contacts (id, organization_id, display_name, cpf_hash, cpf_encrypted)
           values ('${id(6)}', '${ORG_A}', 'herdeiro do CPF', '${HASH_1}', '${CIFRADO}');`);
    expect(lastLine(sql(`select count(*) from public.contacts where organization_id='${ORG_A}' and cpf_hash='${HASH_1}' and is_merged_into is null;`))).toBe("1");
  });
});

describe("anonimização zera os dois", () => {
  const ADMIN = "264aaaaa-1111-4000-8000-000000000001";
  it("fn_lgpd_anonymize_contact não deixa hash nem cifrado", () => {
    sql(`insert into auth.users (id, email) values ('${ADMIN}', 'cpf-admin@invariant.test') on conflict do nothing;
         insert into public.user_organizations (user_id, organization_id, role, accepted_at)
           values ('${ADMIN}', '${ORG_A}', 'admin', now()) on conflict do nothing;
         insert into public.contacts (id, organization_id, display_name, cpf_hash, cpf_encrypted)
           values ('${id(10)}', '${ORG_A}', 'a anonimizar', '${"c".repeat(64)}', '${CIFRADO}');
         set role authenticated;
         select set_config('request.jwt.claims', '{"sub":"${ADMIN}"}', false);
         select public.fn_lgpd_anonymize_contact('${ORG_A}', '${id(10)}');`);
    const r = lastLine(
      sql(`select (cpf_hash is null and cpf_encrypted is null and is_anonymized)::text from public.contacts where id='${id(10)}';`),
    );
    expect(r).toBe("true");
  });
});
