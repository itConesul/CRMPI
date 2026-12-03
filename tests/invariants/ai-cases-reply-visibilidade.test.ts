import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import type { Role } from "@/lib/auth/types";
import { fragmentoSql } from "@/lib/visibilidade/filtros";
import {
  podeVerConversa,
  regraEfetiva,
  type AtorDeVisibilidade,
  type ModoDeVisibilidade,
} from "@/lib/visibilidade/regra";

import { sql } from "./gov-helpers";

/**
 * T3.5 / CA-2 — `docs/specs/sdd/67-t3-5-aplicar-filtro-nas-rotas/03-testes.md`. A prova que o teste da rota NÃO dá.
 *
 * `POST /ai/cases/[id]/reply` lê o caso com `pg`, que ignora a RLS, e a resposta ENVIA mensagem ao lead. O teste da rota
 * (`app/api/v1/ai/cases/[id]/reply/route.test.ts`) prova que a cláusula de visibilidade ENTRA na consulta e que um caso
 * escondido vira 404; ele não prova que o SQL, executado num Postgres de verdade, devolve ZERO linhas para quem está fora
 * do escopo. É isso que este arquivo prova.
 *
 * Como a consulta é a da ROTA e não uma cópia: o texto SQL é LIDO do código-fonte de `route.ts` (o `pool.query` do caso) e
 * executado como `prepare`/`execute`, com os `$n` posicionais que o `pg` usa e o fragmento que `fragmentoSql` monta. Se a
 * rota mudar o formato da consulta ou da chamada, a extração falha em voz alta (e não em silêncio, comparando uma cópia
 * velha). A execução é como superusuário, de propósito: o `pg` da rota também ignora a RLS, então a única defesa é o
 * fragmento, e é ele que está sob prova.
 *
 * Duas camadas de asserção, para que o espelho TypeScript não valide a si mesmo:
 *   1. ÂNCORAS escritas à mão (quem vê qual caso no cenário semeado), independentes de `podeVerConversa`;
 *   2. a matriz inteira (modo × interruptor de setor × ator), contra `podeVerConversa`, que o invariante
 *      `visibilidade-ts-igual-sql` já prova igual ao SQL do banco.
 * E um CONTROLE: o gerente enxerga todos os casos, então "zero linhas" para o agent não é consulta quebrada.
 *
 * Limite declarado: os setores do ator vêm do cenário, não de `department_members` (o carregador é provado em
 * `lib/visibilidade/carregar.test.ts`).
 */

// Namespace próprio: os invariantes compartilham o molde do banco.
const ORG = "34a50000-0000-4000-8000-000000000001";
const SETOR_1 = "34a50000-5555-4000-8000-000000000001";
const SETOR_2 = "34a50000-5555-4000-8000-000000000002";
const CANAL = "34a50000-2222-4000-8000-000000000001";

type Quem = "agent_a" | "agent_b" | "manager" | "admin";
const USUARIO: Record<Quem, string> = {
  agent_a: "34a50000-1111-4000-8000-000000000001",
  agent_b: "34a50000-1111-4000-8000-000000000002",
  manager: "34a50000-1111-4000-8000-000000000003",
  admin: "34a50000-1111-4000-8000-000000000004",
};
const PAPEL: Record<Quem, Role> = { agent_a: "agent", agent_b: "agent", manager: "manager", admin: "admin" };

const MODOS: ModoDeVisibilidade[] = ["all", "own_and_unassigned", "own"];
const DONOS: Array<string | null> = [null, USUARIO.agent_a, USUARIO.agent_b];
const SETORES_DA_CONVERSA: Array<string | null> = [null, SETOR_1, SETOR_2];

/** 9 conversas (3 donos × 3 setores), cada uma com UM caso `awaiting_human`. */
const CASOS: Array<{ caso: string; conversa: string; dono: string | null; setor: string | null }> = [];
for (const dono of DONOS) for (const setor of SETORES_DA_CONVERSA) CASOS.push({ caso: randomUUID(), conversa: randomUUID(), dono, setor });

const lit = (v: string | null): string => (v === null ? "null" : `'${v}'`);

function ator(quem: Quem, setores: string[]): AtorDeVisibilidade {
  return { tipo: "usuario", userId: USUARIO[quem], organizationId: ORG, papel: PAPEL[quem], setores };
}

/** O texto SQL que a ROTA executa, lido do código-fonte, com o marcador do fragmento ainda no lugar. */
function consultaDaRota(): string {
  const fonte = readFileSync(join(process.cwd(), "app/api/v1/ai/cases/[id]/reply/route.ts"), "utf8");
  const chamada = 'fragmentoSql(regra, { assigned: "conv.assigned_to_user_id", department: "conv.department_id" }, 3)';
  if (!fonte.includes(chamada)) {
    throw new Error(`a rota mudou a chamada de fragmentoSql; atualize este invariante junto. Esperado: ${chamada}`);
  }
  const m = /pool\.query<CaseRow>\(\s*`([\s\S]*?)`,\s*\[org\.orgId, caseId, \.\.\.visivel\.params\]/.exec(fonte);
  if (m === null || !(m[1] as string).includes("${visivel.sql}")) {
    throw new Error("não achei a consulta do caso em route.ts (pool.query<CaseRow>); atualize este invariante junto");
  }
  return m[1] as string;
}

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ${(Object.keys(USUARIO) as Quem[]).map((q) => `('${USUARIO[q]}', 'reply-${q}@invariant.test')`).join(",\n      ")}
      on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG}', 'ai-cases-reply-vis', 'AI Cases Reply Visibilidade Inv', 'Reply Vis Inv')
      on conflict do nothing;
    insert into public.departments (id, organization_id, name) values
      ('${SETOR_1}', '${ORG}', 'Vendas'), ('${SETOR_2}', '${ORG}', 'Suporte')
      on conflict do nothing;
    do $v$ begin
      insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
        values ('${CANAL}', '${ORG}', 'reply-vis-inv', '\\x00'::bytea);
    exception when unique_violation then null; end $v$;
  `);
  for (const c of CASOS) {
    const contato = randomUUID();
    sql(`
      insert into public.contacts (id, organization_id, display_name) values ('${contato}', '${ORG}', 'Reply ${c.caso.slice(0, 8)}');
      insert into public.conversations
        (id, organization_id, contact_id, channel_session_id, status, assigned_to_user_id, department_id)
        values ('${c.conversa}', '${ORG}', '${contato}', '${CANAL}', 'open', ${lit(c.dono)}, ${lit(c.setor)});
      insert into public.agent_cases (id, organization_id, conversation_id, status, title, summary, blocker)
        values ('${c.caso}', '${ORG}', '${c.conversa}', 'awaiting_human', 'Caso ${c.caso.slice(0, 8)}', 'resumo', 'alçada');
    `);
  }
});

/** Executa a consulta da ROTA, por caso, para um ator. Devolve os ids de caso que a consulta ENCONTROU. */
function casosAlcancados(modo: ModoDeVisibilidade, setorLigado: boolean, a: AtorDeVisibilidade): string[] {
  const regra = regraEfetiva(a, { modo, setorLigado }, "conversa");
  const f = fragmentoSql(regra, { assigned: "conv.assigned_to_user_id", department: "conv.department_id" }, 3);
  const consulta = consultaDaRota().replace("${visivel.sql}", f.sql);
  const tipos = ["uuid", "uuid", ...f.params.map((p) => (Array.isArray(p) ? "uuid[]" : "uuid"))].join(",");
  const extras = f.params.map((p) => (Array.isArray(p) ? `'{${p.join(",")}}'::uuid[]` : `'${p}'::uuid`));
  const execucoes = CASOS.map((c) => `execute q_reply('${ORG}'::uuid, '${c.caso}'::uuid${extras.map((e) => `, ${e}`).join("")});`).join("\n");
  const out = sql(`
    prepare q_reply(${tipos}) as ${consulta};
    ${execucoes}
    deallocate q_reply;
  `);
  // Cada `execute` devolve 0 ou 1 linha; a consulta seleciona `ac.status` primeiro, e `conversation_id` identifica a linha.
  const conversasAchadas = new Set(
    out
      .split("\n")
      .map((l) => l.split("|"))
      .filter((cols) => cols[0] === "awaiting_human")
      .map((cols) => cols[4]),
  );
  return CASOS.filter((c) => conversasAchadas.has(c.conversa)).map((c) => c.caso);
}

const idsDe = (filtro: (c: (typeof CASOS)[number]) => boolean): string[] => CASOS.filter(filtro).map((c) => c.caso).sort();

describe("CA-2 · a consulta da rota, num Postgres de verdade", () => {
  it("o cenário DISCRIMINA e o controle vale: o gerente alcança os 9 casos (zero linhas para o agent não é consulta quebrada)", () => {
    expect(CASOS).toHaveLength(9);
    expect(casosAlcancados("own", false, ator("manager", [])).sort()).toEqual(idsDe(() => true));
    expect(casosAlcancados("own", false, ator("admin", [])).sort()).toEqual(idsDe(() => true));
  });

  it("ÂNCORA: o agent em `own` alcança SÓ os casos de conversas atribuídas a ele; o do outro agent e o sem dono não", () => {
    const a = casosAlcancados("own", false, ator("agent_a", [])).sort();
    expect(a).toEqual(idsDe((c) => c.dono === USUARIO.agent_a));
    expect(a).toHaveLength(3);
    const b = casosAlcancados("own", false, ator("agent_b", [])).sort();
    expect(b).toEqual(idsDe((c) => c.dono === USUARIO.agent_b));
    // Nenhum caso do agent_b aparece para o agent_a: é o defeito original (responder caso de conversa alheia).
    expect(a.filter((id) => b.includes(id))).toEqual([]);
  });

  it("ÂNCORA: `own_and_unassigned` soma os casos sem dono; `all` entrega os 9", () => {
    expect(casosAlcancados("own_and_unassigned", false, ator("agent_a", [])).sort()).toEqual(
      idsDe((c) => c.dono === USUARIO.agent_a || c.dono === null),
    );
    expect(casosAlcancados("all", false, ator("agent_b", [])).sort()).toEqual(idsDe(() => true));
  });

  it("ÂNCORA: com o interruptor de setor LIGADO, o agent de `all` perde os casos de OUTRO setor, salvo os que são dele (e mantém os sem setor)", () => {
    const visto = casosAlcancados("all", true, ator("agent_a", [SETOR_1])).sort();
    // A regra é "dono OU setor que passa": o caso do próprio agent segue visível mesmo em outro setor.
    expect(visto).toEqual(idsDe((c) => c.setor === null || c.setor === SETOR_1 || c.dono === USUARIO.agent_a));
    expect(visto.length).toBeLessThan(9);
    // O caso de OUTRO agent, em OUTRO setor, é o que some: a prova de que o setor restringe.
    const doOutroEmOutroSetor = CASOS.find((c) => c.dono === USUARIO.agent_b && c.setor === SETOR_2);
    expect(doOutroEmOutroSetor).toBeDefined();
    expect(visto).not.toContain(doOutroEmOutroSetor?.caso);
    // `manager` e `admin` não são restringidos por setor.
    expect(casosAlcancados("all", true, ator("manager", [])).sort()).toEqual(idsDe(() => true));
  });

  for (const setorLigado of [false, true]) {
    for (const modo of MODOS) {
      it(`matriz: modo ${modo}, interruptor ${setorLigado ? "LIGADO" : "desligado"}, todo ator × setores = o conjunto de podeVerConversa`, () => {
        const divergencias: string[] = [];
        let comparacoes = 0;
        for (const quem of Object.keys(USUARIO) as Quem[]) {
          for (const setores of [[], [SETOR_1], [SETOR_1, SETOR_2]]) {
            comparacoes += 1;
            const a = ator(quem, setores);
            const esperado = idsDe((c) => podeVerConversa(a, { modo, setorLigado }, { assignedToUserId: c.dono, departmentId: c.setor }));
            const real = casosAlcancados(modo, setorLigado, a).sort();
            if (JSON.stringify(esperado) !== JSON.stringify(real)) {
              divergencias.push(`${quem} setores=${setores.length}: esperado ${esperado.length} casos, a consulta da rota deu ${real.length}`);
            }
          }
        }
        expect(comparacoes).toBe(12);
        expect(divergencias, "a consulta da rota não alcança o mesmo conjunto que a regra de visibilidade").toEqual([]);
      });
    }
  }

  it("a regra `nada` (sem papel) nunca vira consulta sem filtro: devolve zero casos", () => {
    const semPapel: AtorDeVisibilidade = { tipo: "usuario", userId: randomUUID(), organizationId: ORG, papel: null, setores: [] };
    expect(casosAlcancados("all", false, semPapel)).toEqual([]);
  });
});
