import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import type { Role } from "@/lib/auth/types";
import { fragmentoSql } from "@/lib/visibilidade/filtros";
import {
  podeVerConversa,
  podeVerLead,
  regraEfetiva,
  type AtorDeVisibilidade,
  type ModoDeVisibilidade,
} from "@/lib/visibilidade/regra";

import { sql } from "./gov-helpers";

/**
 * T3.4 / CA-1, CA-3 (parte SQL) e CA-4 (parte SQL) — `docs/specs/sdd/67-t3-4-filtro-de-setor-no-servidor/03-testes.md`.
 *
 * A regra de visibilidade existe em DOIS lugares: o SQL (`fn_can_view_conversation`/`fn_can_view_lead`, a fonte
 * da verdade) e o TypeScript (`lib/visibilidade/regra.ts`, o espelho para código que roda sem RLS). Duplicar
 * uma regra só é aceitável com a prova de que as duas concordam, e é esta (anti-pattern 2 do `CLAUDE.md`).
 *
 * O que está sob prova:
 *
 *  1. **CA-1 — paridade com o BANCO.** Para toda combinação (papel × `visibility_mode` × dono), a decisão do
 *     TypeScript é igual à da função SQL, executada como o usuário (papel `authenticated` + `request.jwt.claims`),
 *     não como o superusuário, que tem `rolbypassrls`. Idem `fn_can_view_lead`/`podeVerLead`.
 *  2. **CA-3 (SQL) — o FRAGMENTO selecione o mesmo conjunto que o predicado**, num conjunto de conversas semeado
 *     (3 donos × 3 setores), executado como `prepare`/`execute` de verdade, ou seja, com os `$n` posicionais que
 *     o chamador `pg` vai usar. Cobre o interruptor de setor LIGADO.
 *  3. **CA-4 (SQL) — contar e paginar na consulta filtrada.** `count(*)` com o fragmento é o `total` do que a pessoa
 *     vê; o controle é que o total SEM filtro é maior (pós-filtrar vazaria esse número).
 *
 * Desde a T4b (migration 0253) a função recebe o setor, e a matriz cobre o interruptor desligado e LIGADO.
 *
 * Arquivo NOVO de propósito: `tests/invariants/**` é congelado contra modificação.
 */

// Namespace próprio: os invariantes compartilham o molde do banco.
const ORG = "34a40000-0000-4000-8000-000000000001";
const SETOR_1 = "34a40000-5555-4000-8000-000000000001";
const SETOR_2 = "34a40000-5555-4000-8000-000000000002";
const CANAL = "34a40000-2222-4000-8000-000000000001";

type Quem = "viewer" | "agent_a" | "agent_b" | "manager" | "admin" | "sem_papel" | "revogado";
const USUARIO: Record<Quem, string> = {
  viewer: "34a40000-1111-4000-8000-000000000001",
  agent_a: "34a40000-1111-4000-8000-000000000002",
  agent_b: "34a40000-1111-4000-8000-000000000003",
  manager: "34a40000-1111-4000-8000-000000000004",
  admin: "34a40000-1111-4000-8000-000000000005",
  sem_papel: "34a40000-1111-4000-8000-000000000006", // existe em auth.users, sem vínculo com a organização
  revogado: "34a40000-1111-4000-8000-000000000007", // era agent, `revoked_at` preenchido
};
/** O papel EFETIVO que `requireRole` entregaria ao TypeScript. `revogado` e `sem_papel` não têm papel ativo. */
const PAPEL: Record<Quem, Role | null> = {
  viewer: "viewer",
  agent_a: "agent",
  agent_b: "agent",
  manager: "manager",
  admin: "admin",
  sem_papel: null,
  revogado: null,
};

/** Platform admin SEM vínculo com a organização: o SQL o libera primeiro (`fn_is_platform_admin()`); o TypeScript não tem esse ator. */
const PLATAFORMA = "34a40000-1111-4000-8000-000000000008";

const MODOS: ModoDeVisibilidade[] = ["all", "own_and_unassigned", "own"];
const DONOS: Array<{ nome: string; id: string | null }> = [
  { nome: "sem dono", id: null },
  { nome: "dono agent_a", id: USUARIO.agent_a },
  { nome: "dono agent_b", id: USUARIO.agent_b },
];

/** Os vínculos semeados em `department_members`: o banco os lê, o TypeScript os recebe no ator. */
const SETORES_DE: Partial<Record<Quem, string[]>> = { viewer: [SETOR_1], agent_a: [SETOR_1], agent_b: [SETOR_2] };

function ator(quem: Quem, setores: string[] = []): AtorDeVisibilidade {
  return { tipo: "usuario", userId: USUARIO[quem], organizationId: ORG, papel: PAPEL[quem], setores };
}

const lit = (v: string | null): string => (v === null ? "null" : `'${v}'`);

function semear(): void {
  sql(`
    insert into auth.users (id, email) values
      ${(Object.keys(USUARIO) as Quem[]).map((q) => `('${USUARIO[q]}', 'vis-${q}@invariant.test')`).join(",\n      ")}
      on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG}', 'vis-ts-sql', 'Visibilidade TS SQL Inv', 'Vis Inv')
      on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at, revoked_at) values
      ('${USUARIO.viewer}', '${ORG}', 'viewer', now(), null),
      ('${USUARIO.agent_a}', '${ORG}', 'agent', now(), null),
      ('${USUARIO.agent_b}', '${ORG}', 'agent', now(), null),
      ('${USUARIO.manager}', '${ORG}', 'manager', now(), null),
      ('${USUARIO.admin}', '${ORG}', 'admin', now(), null),
      ('${USUARIO.revogado}', '${ORG}', 'agent', now(), now())
      on conflict do nothing;
    insert into auth.users (id, email) values ('${PLATAFORMA}', 'vis-plataforma@invariant.test') on conflict do nothing;
    insert into public.platform_admins (user_id, granted_by, scope, mfa_required, reason)
      values ('${PLATAFORMA}', '${PLATAFORMA}', 'full', false, 'invariante visibilidade-ts-igual-sql')
      on conflict do nothing;
    insert into public.departments (id, organization_id, name) values
      ('${SETOR_1}', '${ORG}', 'Vendas'), ('${SETOR_2}', '${ORG}', 'Suporte')
      on conflict do nothing;
    insert into public.department_members (organization_id, department_id, user_id) values
      ('${ORG}', '${SETOR_1}', '${USUARIO.viewer}'),
      ('${ORG}', '${SETOR_1}', '${USUARIO.agent_a}'),
      ('${ORG}', '${SETOR_2}', '${USUARIO.agent_b}')
      on conflict do nothing;
    do $v$ begin
      insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
        values ('${CANAL}', '${ORG}', 'vis-inv', '\\x00'::bytea);
    exception when unique_violation then null; end $v$;
  `);
}

/** As 9 conversas do conjunto: 3 donos × 3 setores. O id é determinístico para o teste comparar conjuntos. */
const SETORES_DA_CONVERSA: Array<string | null> = [null, SETOR_1, SETOR_2];
const CONVERSAS: Array<{ id: string; dono: string | null; setor: string | null }> = [];
for (const d of DONOS) {
  for (const s of SETORES_DA_CONVERSA) {
    CONVERSAS.push({ id: randomUUID(), dono: d.id, setor: s });
  }
}

function semearConversas(): void {
  for (const c of CONVERSAS) {
    const contato = randomUUID();
    sql(`
      insert into public.contacts (id, organization_id, display_name) values ('${contato}', '${ORG}', 'Vis ${c.id.slice(0, 8)}');
      insert into public.conversations
        (id, organization_id, contact_id, channel_session_id, status, assigned_to_user_id, department_id)
        values ('${c.id}', '${ORG}', '${contato}', '${CANAL}', 'open', ${lit(c.dono)}, ${lit(c.setor)});
    `);
  }
}

function definirModo(modo: ModoDeVisibilidade): string {
  return `update public.organizations
             set settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object('visibility_mode', '${modo}')
           where id = '${ORG}';`;
}

/** Roda uma lista de chamadas SQL como CADA usuário (papel `authenticated` + claims), numa sessão só. */
function comoCadaUsuario(
  modo: ModoDeVisibilidade,
  consultas: Array<{ quem: Quem; chave: string; select: string }>,
): Map<string, string> {
  const partes = consultas.map(
    (c) => `
      set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${USUARIO[c.quem]}"}', false);
      select '${c.chave}=' || (${c.select});
      reset role;`,
  );
  const out = sql(`${definirModo(modo)}\n${partes.join("\n")}`);
  const mapa = new Map<string, string>();
  for (const linha of out.split("\n")) {
    const i = linha.indexOf("=");
    if (i > 0 && !linha.startsWith("set_config")) mapa.set(linha.slice(0, i), linha.slice(i + 1));
  }
  return mapa;
}

beforeAll(() => {
  semear();
  semearConversas();
});

describe("CA-1 · paridade com o banco (RF-7)", () => {
  it("o teste vigia a ASSINATURA: fn_can_view_conversation tem só a forma de 3 argumentos (T4b)", () => {
    expect(
      sql(`select string_agg(pronargs::text, ',' order by pronargs) from pg_proc
            where proname = 'fn_can_view_conversation' and pronamespace = 'public'::regnamespace`),
    ).toBe("3");
  });

  it("LIMITE DECLARADO: o platform admin vê tudo no SQL (`fn_is_platform_admin()` vem primeiro) e o TypeScript NÃO tem esse ator", () => {
    // Revisão do #160: as duas funções SQL devolvem `true` primeiro para platform admin, o espelho não tem esse ramo e a
    // matriz não tinha o caso. A diferença é para o lado RESTRITIVO (o TypeScript nega onde o banco libera), então não
    // vaza nada; e é por desenho: a spec (§2.2b) diz que o platform admin chega à rota de pessoa como PAPEL EFETIVO pela
    // sessão de suporte (`requireRole`), e as rotas de plataforma estão isentas por categoria na varredura. Este caso
    // registra o fato, e fica vermelho se alguém "consertar" o espelho sem decidir o ator.
    for (const modo of MODOS) {
      sql(definirModo(modo));
      const out = sql(`
        set role authenticated;
        select set_config('request.jwt.claims', '{"sub":"${PLATAFORMA}"}', false);
        select public.fn_can_view_conversation('${ORG}', null::uuid, null::uuid)::text || '|' || public.fn_can_view_lead('${ORG}', null::uuid, null::uuid)::text;
      `);
      expect(out.split("\n").pop(), `modo ${modo}`).toBe("true|true");
    }
    const semPapel: AtorDeVisibilidade = { tipo: "usuario", userId: PLATAFORMA, organizationId: ORG, papel: null, setores: [] };
    const ctx = { modo: "own" as const, setorLigado: false };
    expect(podeVerConversa(semPapel, ctx, { assignedToUserId: null, departmentId: null })).toBe(false);
    expect(podeVerLead(semPapel, ctx, { ownerUserId: null })).toBe(false);
  });

  for (const modo of MODOS) {
    for (const setorLigado of [false, true]) {
      it(`fn_can_view_conversation = podeVerConversa, modo ${modo}, interruptor ${setorLigado ? "LIGADO" : "desligado"}, papel × dono × setor`, () => {
        sql(`update public.organizations set settings = coalesce(settings, '{}'::jsonb)
               || jsonb_build_object('department_isolation', jsonb_build_object('enabled', ${setorLigado}))
             where id = '${ORG}';`);
        const casos = (Object.keys(USUARIO) as Quem[]).flatMap((quem) =>
          DONOS.flatMap((d) => SETORES_DA_CONVERSA.map((setor) => ({ quem, d, setor, chave: `conv|${quem}|${d.nome}|${setor}` }))),
        );
        const sqlResp = comoCadaUsuario(
          modo,
          casos.map((c) => ({
            quem: c.quem,
            chave: c.chave,
            select: `public.fn_can_view_conversation('${ORG}', ${lit(c.d.id)}::uuid, ${lit(c.setor)}::uuid)`,
          })),
        );
        const divergencias: string[] = [];
        for (const c of casos) {
          const noBanco = sqlResp.get(c.chave) === "true";
          const noTs = podeVerConversa(
            ator(c.quem, SETORES_DE[c.quem] ?? []),
            { modo, setorLigado },
            { assignedToUserId: c.d.id, departmentId: c.setor },
          );
          if (noBanco !== noTs) divergencias.push(`${c.quem}, ${c.d.nome}, setor ${c.setor}: banco=${noBanco} ts=${noTs}`);
        }
        expect(casos).toHaveLength(63);
        expect(divergencias, "o espelho divergiu do banco").toEqual([]);
      });
    }

    it(`fn_can_view_lead = podeVerLead, modo ${modo}, todo papel × todo dono`, () => {
      const consultas = (Object.keys(USUARIO) as Quem[]).flatMap((quem) =>
        DONOS.map((d) => ({
          quem,
          chave: `lead|${quem}|${d.nome}`,
          select: `public.fn_can_view_lead('${ORG}', ${lit(d.id)}::uuid, null::uuid)`,
        })),
      );
      const sqlResp = comoCadaUsuario(modo, consultas);
      const divergencias: string[] = [];
      for (const quem of Object.keys(USUARIO) as Quem[]) {
        for (const d of DONOS) {
          const noBanco = sqlResp.get(`lead|${quem}|${d.nome}`) === "true";
          // O lead NÃO tem setor: o interruptor ligado não pode mudar nada, e o teste liga-o para provar.
          const noTs = podeVerLead(ator(quem, [SETOR_1]), { modo, setorLigado: true }, { ownerUserId: d.id });
          if (noBanco !== noTs) divergencias.push(`${quem}, ${d.nome}: banco=${noBanco} ts=${noTs}`);
        }
      }
      expect(divergencias, "o espelho do lead divergiu do banco").toEqual([]);
    });
  }
});

/** Executa o fragmento como `prepare`/`execute`: o MESMO caminho de `$n` posicionais que o chamador `pg` usa. */
function idsPeloFragmento(regra: ReturnType<typeof regraEfetiva>, indice: number): string[] {
  const f = fragmentoSql(regra, { assigned: "c.assigned_to_user_id", department: "c.department_id" }, 1);
  const tipos = f.params.map((p) => (Array.isArray(p) ? "uuid[]" : "uuid"));
  const valores = f.params.map((p) => (Array.isArray(p) ? `'{${p.join(",")}}'::uuid[]` : `'${p}'::uuid`));
  const nome = `vis_${indice}`;
  const out = sql(`
    prepare ${nome}${tipos.length ? `(${tipos.join(",")})` : ""} as
      select coalesce(string_agg(c.id::text, ',' order by c.id), '')
        from public.conversations c
       where c.organization_id = '${ORG}' and ${f.sql};
    execute ${nome}${valores.length ? `(${valores.join(",")})` : ""};
    deallocate ${nome};
  `);
  const ultima = out.split("\n").filter((l) => l !== "PREPARE" && l !== "DEALLOCATE").pop() ?? "";
  return ultima === "" ? [] : ultima.split(",");
}

describe("CA-3 (SQL) · o fragmento seleciona o mesmo conjunto que o predicado", () => {
  const SETORES_DO_ATOR: string[][] = [[], [SETOR_1], [SETOR_1, SETOR_2]];
  const QUEM: Quem[] = ["viewer", "agent_a", "agent_b", "manager", "sem_papel"];
  let n = 0;

  for (const setorLigado of [false, true]) {
    for (const modo of MODOS) {
      it(`modo ${modo}, interruptor de setor ${setorLigado ? "LIGADO" : "desligado"}: todo papel × todo conjunto de setores`, () => {
        const divergencias: string[] = [];
        let comparacoes = 0;
        for (const quem of QUEM) {
          for (const setores of SETORES_DO_ATOR) {
            n += 1;
            comparacoes += 1;
            const a = ator(quem, setores);
            const ctx = { modo, setorLigado };
            const esperado = CONVERSAS.filter((c) => podeVerConversa(a, ctx, { assignedToUserId: c.dono, departmentId: c.setor }))
              .map((c) => c.id)
              .sort();
            const real = idsPeloFragmento(regraEfetiva(a, ctx), n).sort();
            if (JSON.stringify(esperado) !== JSON.stringify(real)) {
              divergencias.push(`${quem} setores=${setores.length}: esperado ${esperado.length} linhas, o fragmento deu ${real.length}`);
            }
          }
        }
        expect(comparacoes).toBe(QUEM.length * SETORES_DO_ATOR.length);
        expect(divergencias, "o fragmento SQL não seleciona o mesmo que o predicado").toEqual([]);
      });
    }
  }

  it("controle: o conjunto semeado DISCRIMINA (agent em own não vê tudo, e o setor ligado esconde mais ainda)", () => {
    const agente = ator("agent_a", [SETOR_1]);
    const ids = (ctx: { modo: ModoDeVisibilidade; setorLigado: boolean }) =>
      CONVERSAS.filter((c) => podeVerConversa(agente, ctx, { assignedToUserId: c.dono, departmentId: c.setor })).length;
    expect(ids({ modo: "all", setorLigado: false })).toBe(9);
    expect(ids({ modo: "all", setorLigado: true })).toBeLessThan(9);
    expect(ids({ modo: "own", setorLigado: false })).toBeLessThan(ids({ modo: "all", setorLigado: false }));
  });
});

describe("CA-4 (SQL) · total e página saem da consulta já filtrada", () => {
  it("count(*) com o fragmento é o total do que a pessoa vê, e é MENOR que o total sem filtro", () => {
    const a = ator("agent_a", [SETOR_1]);
    const ctx = { modo: "own_and_unassigned" as const, setorLigado: true };
    const esperado = CONVERSAS.filter((c) => podeVerConversa(a, ctx, { assignedToUserId: c.dono, departmentId: c.setor })).length;
    const f = fragmentoSql(regraEfetiva(a, ctx), { assigned: "c.assigned_to_user_id", department: "c.department_id" }, 1);
    const tipos = f.params.map((p) => (Array.isArray(p) ? "uuid[]" : "uuid")).join(",");
    const valores = f.params.map((p) => (Array.isArray(p) ? `'{${p.join(",")}}'::uuid[]` : `'${p}'::uuid`)).join(",");
    const out = sql(`
      prepare vis_total(${tipos}) as select count(*) from public.conversations c where c.organization_id = '${ORG}' and ${f.sql};
      execute vis_total(${valores});
      select count(*) from public.conversations where organization_id = '${ORG}';
    `);
    const [filtrado, semFiltro] = out.split("\n").filter((l) => /^\d+$/.test(l)).map(Number) as [number, number];
    expect(filtrado).toBe(esperado);
    expect(semFiltro).toBe(9);
    expect(filtrado).toBeLessThan(semFiltro);
  });
});
