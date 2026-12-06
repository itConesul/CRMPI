import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * O AVISO `routing_unassigned` GRAVA A CONVERSA (T6 da T3.3b da #67, migration 0251; spec
 * `docs/specs/sdd/67-t3-3b-aviso-diz-a-conversa/`, Q-3 aceita pelo dono em 2026-12-02).
 *
 * `fn_routing_unassigned_notice` é o ÚNICO emissor de aviso de conversa que roda em SQL. A coluna `agent_inbox_items.conversation_id`
 * (0250) só ajuda a T4b se as linhas NOVAS a trouxerem; sem esta migration a conversa sem responsável ficaria `null` para sempre.
 * O que está sob prova:
 *
 *  1. o `insert` grava `conversation_id` = a conversa, junto de `ref_kind`/`ref_id` (o resolvedor de destino e o `on conflict`
 *     dependem deles);
 *  2. o `do update` do conflito CURA a coluna: um aviso antigo (sem a coluna) que reabre passa a tê-la, e continua UMA linha;
 *  3. a guarda é a de sempre: conversa com responsável, ou de OUTRA organização, não abre aviso nenhum;
 *  4. **os privilégios das DUAS origens de EXECUTE** (CLAUDE.md, migrations §9): nem PUBLIC nem `anon` nem `authenticated`; só
 *     `service_role`. Uma função em `public` nasce exposta, e tratar só uma das origens deixa o gate verde com a função alcançável;
 *  5. o apêndice do baseline fica ANTES do bloco `VARREDURA anon`, que proíbe `create function` depois dele.
 */

const BASELINE = join(process.cwd(), "supabase", "baseline.sql");
const MARCADOR = "-- ---- routing_unassigned grava a conversa (migration 0251) ----";
const VARREDURA = "-- ---- VARREDURA anon";

const u = (n: number): string => `3a3c0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ORG_A = u(1);
const ORG_B = u(2);
const DONO = u(10);
const CANAL_A = u(20);
const CANAL_B = u(21);
const CONV_LIVRE = u(100); // aberta e SEM responsável
const CONV_COM_DONO = u(101); // tem responsável: a guarda a recusa
const CONV_DA_B = u(102); // de OUTRA organização
const contatoDe = (n: number): string => u(200 + n);

const FN = "public.fn_routing_unassigned_notice(uuid,uuid,text)";

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${DONO}', 'rt-dono@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG_A}', 'rt-a', 'RT A', 'RT A'), ('${ORG_B}', 'rt-b', 'RT B', 'RT B') on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values ('${DONO}', '${ORG_A}', 'agent', now()) on conflict do nothing;
    do $rt$ begin
      insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values
        ('${CANAL_A}', '${ORG_A}', 'rt-a', '\\x00'::bytea), ('${CANAL_B}', '${ORG_B}', 'rt-b', '\\x00'::bytea);
    exception when unique_violation then null; end $rt$;
    insert into public.contacts (id, organization_id, display_name) values
      ('${contatoDe(0)}', '${ORG_A}', 'RT 0'), ('${contatoDe(1)}', '${ORG_A}', 'RT 1'), ('${contatoDe(2)}', '${ORG_B}', 'RT 2') on conflict do nothing;
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, assigned_to_user_id) values
      ('${CONV_LIVRE}', '${ORG_A}', '${contatoDe(0)}', '${CANAL_A}', 'open', null),
      ('${CONV_COM_DONO}', '${ORG_A}', '${contatoDe(1)}', '${CANAL_A}', 'open', '${DONO}'),
      ('${CONV_DA_B}', '${ORG_B}', '${contatoDe(2)}', '${CANAL_B}', 'open', null) on conflict do nothing;
  `);
});

const avisos = (org: string, conv: string): string =>
  sql(`select count(*) from public.agent_inbox_items where organization_id = '${org}' and kind = 'routing_unassigned' and ref_id = '${conv}'`);
const coluna = (org: string, conv: string): string =>
  sql(`select coalesce(conversation_id::text, '(null)') from public.agent_inbox_items where organization_id = '${org}' and kind = 'routing_unassigned' and ref_id = '${conv}'`);

describe("a função grava a conversa do aviso", () => {
  it("o insert grava `conversation_id` = a conversa, junto de `ref_kind`/`ref_id`", () => {
    sql(`select public.fn_routing_unassigned_notice('${ORG_A}', '${CONV_LIVRE}', 'no_eligible')`);
    expect(avisos(ORG_A, CONV_LIVRE)).toBe("1");
    expect(coluna(ORG_A, CONV_LIVRE)).toBe(CONV_LIVRE);
    expect(sql(`select ref_kind from public.agent_inbox_items where organization_id = '${ORG_A}' and kind = 'routing_unassigned' and ref_id = '${CONV_LIVRE}'`)).toBe("conversation");
  });

  it("o conflito CURA a coluna: aviso antigo (sem ela) que reabre passa a tê-la, e segue UMA linha", () => {
    // Estado de um aviso anterior à 0250, já resolvido: sem a coluna.
    sql(`update public.agent_inbox_items set conversation_id = null, status = 'resolved'
          where organization_id = '${ORG_A}' and kind = 'routing_unassigned' and ref_id = '${CONV_LIVRE}'`);
    expect(coluna(ORG_A, CONV_LIVRE)).toBe("(null)");

    sql(`select public.fn_routing_unassigned_notice('${ORG_A}', '${CONV_LIVRE}', 'no_eligible')`);
    expect(avisos(ORG_A, CONV_LIVRE), "o conflito não pode abrir uma segunda linha").toBe("1");
    expect(coluna(ORG_A, CONV_LIVRE), "o do update tem de gravar a conversa").toBe(CONV_LIVRE);
    expect(sql(`select status from public.agent_inbox_items where organization_id = '${ORG_A}' and kind = 'routing_unassigned' and ref_id = '${CONV_LIVRE}'`)).toBe("open");
  });

  it("a guarda é a de sempre: conversa COM responsável não abre aviso", () => {
    sql(`select public.fn_routing_unassigned_notice('${ORG_A}', '${CONV_COM_DONO}', 'no_eligible')`);
    expect(avisos(ORG_A, CONV_COM_DONO)).toBe("0");
  });

  it("a guarda é a de sempre: conversa de OUTRA organização não abre aviso (nem esbarra na FK)", () => {
    sql(`select public.fn_routing_unassigned_notice('${ORG_A}', '${CONV_DA_B}', 'no_eligible')`);
    expect(avisos(ORG_A, CONV_DA_B)).toBe("0");
    expect(avisos(ORG_B, CONV_DA_B)).toBe("0");
  });
});

describe("privilégios: as DUAS origens de EXECUTE (CLAUDE.md, migrations §9)", () => {
  const pode = (papel: string): string => sql(`select has_function_privilege('${papel}', '${FN}', 'execute')`);

  it("anon e authenticated NÃO executam; service_role executa", () => {
    expect(pode("anon"), "grant direto a anon (origem A, o ALTER DEFAULT PRIVILEGES do baseline)").toBe("f");
    expect(pode("authenticated")).toBe("f");
    expect(pode("service_role")).toBe("t");
  });

  it("PUBLIC (origem B, o grant que o Postgres dá ao criar) também NÃO executa", () => {
    // grantee 0 = PUBLIC. `has_function_privilege('anon')` seria verdadeiro por herança de PUBLIC, então só esta consulta
    // distingue as duas origens.
    expect(sql(`select count(*) from pg_proc p, aclexplode(p.proacl) a where p.oid = '${FN}'::regprocedure and a.grantee = 0`)).toBe("0");
  });

  it("segue `security definer` (a função escreve em `agent_inbox_items` por quem a chama com o client admin)", () => {
    expect(sql(`select prosecdef from pg_proc where oid = '${FN}'::regprocedure`)).toBe("t");
  });
});

describe("o apêndice do baseline", () => {
  const texto = readFileSync(BASELINE, "utf8");

  it("existe, e fica ANTES do bloco `VARREDURA anon` (que proíbe `create function` depois dele)", () => {
    const i = texto.indexOf(MARCADOR);
    const v = texto.indexOf(VARREDURA);
    expect(i, `marcador "${MARCADOR}" ausente do baseline.sql`).toBeGreaterThan(-1);
    expect(v).toBeGreaterThan(-1);
    expect(i).toBeLessThan(v);
  });

  it("a migration e o apêndice dizem a MESMA coisa (o self-host só aplica o baseline)", () => {
    const migration = readFileSync(join(process.cwd(), "supabase", "migrations", "20261202160000_0251_routing_unassigned_diz_a_conversa.sql"), "utf8");
    expect(texto).toContain(migration.trimEnd());
  });
});
