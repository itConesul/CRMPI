import { describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * P1d-3 DO PILOTO: nenhuma tabela filha de contato (coluna `contact_id`) é legível pela sessão só por pertencer à organização.
 *
 * Varredura de CATÁLOGO, não lista fixa: toda tabela de `public` com `contact_id` e privilégio de SELECT para `authenticated` precisa de
 * uma policy de leitura (permissiva ou restritiva) que olhe ALCANCE (função de visibilidade, conversa visível, papel mínimo), ou de
 * nenhuma policy de leitura (o RLS nega). Tabela nova com `contact_id` e política só por organização reprova aqui. O comportamento de
 * cada tabela está provado nos testes por papel (p1b, p1d-1, p1d-2, tabelas-seguem-a-conversa); este protege contra a TABELA NOVA.
 * Dá nome ao que fecha a pendência `tabelas_filhas_de_contato` (item 3 de 04-tarefas.md).
 */
const OFENSORAS = (tabela?: string) => `
  select c.table_name
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
   where c.table_schema = 'public' and c.column_name = 'contact_id'
     ${tabela ? `and c.table_name = '${tabela}'` : ""}
     and has_table_privilege('authenticated', format('public.%I', c.table_name), 'select')
     and exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.table_name and p.cmd in ('SELECT', 'ALL'))
     and not exists (
       select 1 from pg_policies p
        where p.schemaname = 'public' and p.tablename = c.table_name and p.cmd in ('SELECT', 'ALL')
          and coalesce(p.qual, '') ~* '(fn_can_view_|fn_pode_ver_|fn_demanda_visivel|fn_ctx_alcance|private_acesso\\.|from conversations|from public\\.conversations|fn_role_at_least\\(organization_id, ''(manager|admin)''|fn_user_unit|fn_task_link)')
   order by 1`;

describe("P1d-3 · tabelas filhas de contato seguem o alcance", () => {
  it("nenhuma tabela com contact_id e SELECT para a sessão tem só política por organização", () => {
    const ofensoras = sql(OFENSORAS()).trim();
    expect(ofensoras, `tabelas filhas de contato legíveis só por organização:\n${ofensoras}`).toBe("");
  });

  it("sabotagem: uma tabela nova com contact_id e política só por organização é ACUSADA", () => {
    const out = sql(`
      begin;
      create table public.zz_filha_sabotagem (id uuid primary key default gen_random_uuid(), organization_id uuid not null, contact_id uuid);
      alter table public.zz_filha_sabotagem enable row level security;
      grant select on public.zz_filha_sabotagem to authenticated;
      create policy zz_org on public.zz_filha_sabotagem for select using (organization_id in (select fn_user_org_ids()));
      ${OFENSORAS("zz_filha_sabotagem")};
      rollback;
    `);
    expect(out).toContain("zz_filha_sabotagem");
  });
});
