import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql } from "./gov-helpers";

/**
 * fn_painel_supervisao com o comando por `left join` (migration 0277; #72, decisão do dono em 2026-12-15).
 *
 * ## O que se guarda aqui
 *
 * A 0277 troca UMA coisa no corpo da função: a CTE `conv` deixa de chamar `comando_da_conversa(c)` (que lê `contacts` duas vezes
 * por conversa, sob a RLS) e passa a `left join public.contacts` + `fn_comando_da_conversa`. Isso só vale se o RESULTADO não mudar.
 * O oráculo é o corpo ANTIGO, lido da migration 0271 em disco e recriado aqui com outro nome: a conta que existia, não uma
 * reescrita de memória. `painel-supervisao.test.ts` segue provando o que o painel CONTA; este arquivo prova que a troca não mexeu.
 *
 * - **equivalência por papel**  gerente, admin, agente, outro agente e viewer recebem exatamente o JSON que o corpo antigo daria a
 *                               eles (a RLS decide o alcance; a troca não pode mudá-lo), com e sem automático na organização.
 * - **interruptor ligado**      a matriz do piloto (2 unidades): os seis papéis, igualdade com o corpo antigo.
 * - **a fixture não é vazia**   números distintos e não nulos em cada contador e no TME; senão "igual" seria zero contra zero.
 * - **isolamento e acesso**     a organização vizinha não vaza, quem não é membro recebe zeros, a anon não chama.
 * - **catraca de custo**        o corpo não pode voltar a chamar `comando_da_conversa(` (a leitura de `contacts` por linha), e segue
 *                               `security invoker`.
 * - **sabotagem**               quatro cópias com a trava errada DIVERGEM do oráculo: prova que a fixture distingue o certo do errado.
 *
 * Contato invisível a quem vê a conversa não existe hoje (`fn_can_view_contact` libera o contato quando a pessoa vê QUALQUER
 * conversa dele): o `coalesce(ct.*, false)` é cinto de segurança, e o bloco do interruptor ligado reprova se isso mudar.
 */

const ORG = "a7a70000-0000-4000-8000-000000000001"; // interruptor desligado
const ORG_VIZ = "a7a70000-0000-4000-8000-000000000002";
const ORG_U = "a7a70000-0000-4000-8000-000000000003"; // interruptor LIGADO, matriz do piloto
const GERENTE = "a7a71111-0000-4000-8000-000000000001";
const AGENTE = "a7a71111-0000-4000-8000-000000000002";
const OUTRO_AGENTE = "a7a71111-0000-4000-8000-000000000003";
const VIEWER = "a7a71111-0000-4000-8000-000000000004";
const ADMIN = "a7a71111-0000-4000-8000-000000000005";
const GERENTE_VIZ = "a7a71111-0000-4000-8000-000000000006";
const FORASTEIRO = "a7a71111-0000-4000-8000-000000000007"; // sem vínculo com nenhuma organização
const GERENTE_U1 = "a7a71111-0000-4000-8000-000000000008"; // gerente só da unidade 1
const GERENTE_U2 = "a7a71111-0000-4000-8000-000000000009"; // gerente só da unidade 2
const ADMIN_U = "a7a71111-0000-4000-8000-00000000000a";
const AGENTE_D1 = "a7a71111-0000-4000-8000-00000000000b";
const AGENTE_D2 = "a7a71111-0000-4000-8000-00000000000c";
const VIEWER_U = "a7a71111-0000-4000-8000-00000000000d";
const UNIDADE_1 = "a7a73333-0000-4000-8000-000000000001";
const UNIDADE_2 = "a7a73333-0000-4000-8000-000000000002";
const DEPTO_1 = "a7a73333-0000-4000-8000-000000000011";
const DEPTO_2 = "a7a73333-0000-4000-8000-000000000012";
const USUARIOS: Array<[string, string | null, string]> = [
  [GERENTE_U1, ORG_U, "manager"],
  [GERENTE_U2, ORG_U, "manager"],
  [ADMIN_U, ORG_U, "admin"],
  [AGENTE_D1, ORG_U, "agent"],
  [AGENTE_D2, ORG_U, "agent"],
  [VIEWER_U, ORG_U, "viewer"],
  [GERENTE, ORG, "manager"],
  [AGENTE, ORG, "agent"],
  [OUTRO_AGENTE, ORG, "agent"],
  [VIEWER, ORG, "viewer"],
  [ADMIN, ORG, "admin"],
  [GERENTE_VIZ, ORG_VIZ, "manager"],
  [FORASTEIRO, null, "viewer"],
];
const SESSAO = (org: string) => `a7a72222-0000-4000-8000-00000000000${org === ORG ? 1 : org === ORG_VIZ ? 2 : 3}`;

/** O início do dia da organização (fuso de São Paulo, o das três), pelo relógio do banco. */
const SP = `(date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')`;

let seq = 0;
const uuid = (g: string) => `a7a7${g}-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

/** Um contato + uma conversa. Devolve o id da conversa. */
function conversa(org: string, o: {
  status: string;
  dono?: string;
  forceHuman?: boolean;
  bloqueado?: boolean;
  silenciadoAte?: string; // expressão SQL
  departamento?: string;
  mudouEm?: string; // expressão SQL
}): string {
  const contato = uuid("4444");
  const conv = uuid("5555");
  sql(`insert into public.contacts (id, organization_id, display_name, force_human, is_blocked)
         values ('${contato}', '${org}', 'Contato ${seq}', ${o.forceHuman ? "true" : "false"}, ${o.bloqueado ? "true" : "false"});`);
  sql(`insert into public.conversations
         (id, organization_id, contact_id, channel_session_id, channel, status, status_changed_at, assigned_to_user_id, bot_silenced_until, department_id)
         values ('${conv}', '${org}', '${contato}', '${SESSAO(org)}', 'whatsapp', '${o.status}', ${o.mudouEm ?? "now()"},
                 ${o.dono ? `'${o.dono}'` : "null"}, ${o.silenciadoAte ?? "null"}, ${o.departamento ? `'${o.departamento}'` : "null"});`);
  return conv;
}

/** Uma sessão de atendimento (`demandas`) aberta hoje na conversa, respondida por `por` seis minutos depois. */
function sessaoRespondida(org: string, conv: string, minutoDoDia: number, por: string): void {
  const demanda = uuid("6666");
  sql(`
    insert into public.demandas (id, organization_id, contact_id, aberta_em)
      select '${demanda}', '${org}', c.contact_id, ${SP} + interval '${minutoDoDia} minutes'
        from public.conversations c where c.id = '${conv}';
    insert into public.demanda_conversas (organization_id, demanda_id, conversation_id) values ('${org}', '${demanda}', '${conv}');
    insert into public.messages
      (organization_id, conversation_id, channel_session_id, contact_id, type, direction, status, sent_via, sent_at, body, sent_by_user_id)
      select '${org}', c.id, c.channel_session_id, c.contact_id, 'text', 'outbound', 'sent', 'user',
             ${SP} + interval '${minutoDoDia + 6} minutes', 'resposta', '${por}'
        from public.conversations c where c.id = '${conv}';`);
}

type Painel = {
  na_fila: number;
  em_atendimento: number;
  finalizados_hoje: number;
  tme_medio_segundos: number | null;
  sessoes_com_resposta: number;
  operadores: Array<{ user_id: string; online: boolean; chats_abertos: number; tme_medio_segundos: number | null; sessoes_com_resposta: number }>;
};

const COMO = (user: string) => `
  set role authenticated;
  select set_config('request.jwt.claims', '{"sub":"${user}"}', false);`;

/** A função como o PostgREST a chamaria: `authenticated`, com os claims do usuário. `funcao` troca o nome (oráculo, sabotagem). */
function painel(funcao: string, user: string, org: string, incluiAutomatico: boolean): Painel {
  const p = JSON.parse(lastLine(sql(`${COMO(user)} select public.${funcao}('${org}'::uuid, ${incluiAutomatico});`))) as Painel & Record<string, unknown>;
  // A 0282 acrescentou o TME no expediente. Este arquivo prova só o que o painel CONTA (o corrido e os contadores), contra o corpo
  // antigo; o campo novo tem invariante próprio em tme-no-expediente.test.ts.
  delete p.tme_expediente_medio_segundos;
  delete p.expediente_configurado;
  for (const o of p.operadores as Array<Record<string, unknown>>) delete o.tme_expediente_medio_segundos;
  return p;
}
const novo = (u: string, o: string, a: boolean) => painel("fn_painel_supervisao", u, o, a);
const antigo = (u: string, o: string, a: boolean) => painel("fn_painel_supervisao_antiga", u, o, a);

/** O corpo da 0271, lido do disco, com outro nome: o oráculo é o que existia, não uma cópia de memória. */
function corpoAntigo(): string {
  const migration = readFileSync(join(process.cwd(), "supabase/migrations/20261214120000_0271_fn_painel_supervisao.sql"), "utf8");
  const achou = migration.match(/create or replace function public\.fn_painel_supervisao\([\s\S]*?\n\$\$;/);
  if (!achou) throw new Error("não achei o corpo da 0271: o formato da migration mudou?");
  return achou[0].replace("public.fn_painel_supervisao(", "public.fn_painel_supervisao_antiga(");
}

beforeAll(() => {
  sql(`
    delete from public.organizations where id in ('${ORG}', '${ORG_VIZ}', '${ORG_U}');
    delete from auth.users where id in (${USUARIOS.map(([id]) => `'${id}'`).join(",")});
    drop function if exists public.fn_painel_supervisao_antiga(uuid, boolean);
  `);
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name, timezone) values
      ('${ORG}', 'painel-lj-a', 'Painel LJ A', 'Painel LJ A', 'America/Sao_Paulo'),
      ('${ORG_VIZ}', 'painel-lj-b', 'Painel LJ B', 'Painel LJ B', 'America/Sao_Paulo'),
      ('${ORG_U}', 'painel-lj-u', 'Painel LJ U', 'Painel LJ U', 'America/Sao_Paulo');
    update public.organizations set settings = settings || '{"unit_access":{"enabled":true}}'::jsonb where id = '${ORG_U}';
    ${USUARIOS.map(([id]) => `insert into auth.users (id, email) values ('${id}', 'pljb-${String(id).slice(-4)}@invariant.test');`).join("\n")}
    ${USUARIOS.filter(([, org]) => org)
      .map(([id, org, role]) => `insert into public.user_organizations (user_id, organization_id, role, accepted_at) values ('${id}', '${org}', '${role}', now());`)
      .join("\n")}
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values
      ('${SESSAO(ORG)}', '${ORG}', 'pljb-a', '\\x00'::bytea), ('${SESSAO(ORG_VIZ)}', '${ORG_VIZ}', 'pljb-b', '\\x00'::bytea),
      ('${SESSAO(ORG_U)}', '${ORG_U}', 'pljb-u', '\\x00'::bytea);
    insert into public.attendant_availability (organization_id, user_id, is_available, last_heartbeat_at)
      values ('${ORG}', '${AGENTE}', true, now()), ('${ORG_U}', '${AGENTE_D1}', true, now());
    insert into public.organization_units (id, organization_id, name)
      values ('${UNIDADE_1}', '${ORG_U}', 'Unidade 1'), ('${UNIDADE_2}', '${ORG_U}', 'Unidade 2');
    insert into public.departments (id, organization_id, name, unit_id)
      values ('${DEPTO_1}', '${ORG_U}', 'Depto 1', '${UNIDADE_1}'), ('${DEPTO_2}', '${ORG_U}', 'Depto 2', '${UNIDADE_2}');
    insert into public.manager_units (organization_id, unit_id, user_id)
      values ('${ORG_U}', '${UNIDADE_1}', '${GERENTE_U1}'), ('${ORG_U}', '${UNIDADE_2}', '${GERENTE_U2}');
    insert into public.department_members (organization_id, department_id, user_id)
      values ('${ORG_U}', '${DEPTO_1}', '${AGENTE_D1}'), ('${ORG_U}', '${DEPTO_2}', '${AGENTE_D2}');
  `);

  // O oráculo: o corpo da 0271, sob outro nome, com o mesmo grant. Só este arquivo o enxerga.
  sql(corpoAntigo());
  sql(`grant execute on function public.fn_painel_supervisao_antiga(uuid, boolean) to authenticated;`);

  // Sem dono, sem trava: o robô atende (`automatico`).
  conversa(ORG, { status: "open" });
  conversa(ORG, { status: "pending" });
  // Travas que mandam para a Fila humana (`aguardando`).
  conversa(ORG, { status: "open", forceHuman: true });
  conversa(ORG, { status: "open", bloqueado: true });
  conversa(ORG, { status: "open", silenciadoAte: "now() + interval '1 hour'" });
  conversa(ORG, { status: "open", silenciadoAte: "now() - interval '1 hour'" }); // silêncio vencido: volta ao automático
  // Com dono: `humano`.
  const c1 = conversa(ORG, { status: "claimed", dono: AGENTE });
  const c2 = conversa(ORG, { status: "claimed", dono: AGENTE, forceHuman: true }); // dono vence a trava
  conversa(ORG, { status: "claimed", dono: OUTRO_AGENTE });
  // Finalizada HOJE com dono: `humano`, mas NÃO é "em atendimento" (a sabotagem (d) esquece disso). Finalizada ONTEM: fora de tudo.
  conversa(ORG, { status: "closed", dono: AGENTE });
  conversa(ORG, { status: "closed", dono: OUTRO_AGENTE, mudouEm: `${SP} - interval '1 hour'` });
  conversa(ORG, { status: "archived", dono: OUTRO_AGENTE });
  conversa(ORG, { status: "resolved" });
  // TME: duas sessões respondidas hoje, por pessoas diferentes (seis minutos cada).
  sessaoRespondida(ORG, c1, 1, AGENTE);
  sessaoRespondida(ORG, c2, 2, OUTRO_AGENTE);

  // Org com o interruptor de unidades LIGADO: conversas nos dois departamentos e sem departamento, com travas variadas.
  let primeira: string | undefined;
  for (const depto of [DEPTO_1, DEPTO_2, undefined]) {
    conversa(ORG_U, { status: "open", departamento: depto });
    conversa(ORG_U, { status: "open", departamento: depto, forceHuman: true });
    conversa(ORG_U, { status: "open", departamento: depto, bloqueado: true });
    const a = conversa(ORG_U, { status: "claimed", dono: AGENTE_D1, departamento: depto });
    primeira ??= a;
    conversa(ORG_U, { status: "claimed", dono: AGENTE_D2, departamento: depto, forceHuman: true });
    conversa(ORG_U, { status: "closed", dono: AGENTE_D1, departamento: depto });
  }
  sessaoRespondida(ORG_U, primeira as string, 3, AGENTE_D1);

  // A vizinha: não pode aparecer em nenhuma conta da ORG.
  conversa(ORG_VIZ, { status: "open", forceHuman: true });
  conversa(ORG_VIZ, { status: "claimed", dono: GERENTE_VIZ });
});

afterAll(() => {
  sql(`drop function if exists public.fn_painel_supervisao_antiga(uuid, boolean);
       drop function if exists public.fn_painel_sabotado(uuid, boolean);`);
});

const AUTOMATICO = [["org sem automático", true], ["org com automático", false]] as const;

describe("equivalência por papel: o painel devolve o que o corpo antigo dava", () => {
  for (const [rotulo, user] of [["gerente", GERENTE], ["admin", ADMIN]] as const) {
    for (const [conjunto, inclui] of AUTOMATICO) {
      it(`${rotulo}, ${conjunto}`, () => {
        expect(novo(user, ORG, inclui)).toEqual(antigo(user, ORG, inclui));
      });
    }
  }

  it("a fixture não compara zero com zero: o gerente vê números distintos e não nulos", () => {
    const g = novo(GERENTE, ORG, false);
    expect(g.na_fila).toBe(3); // forceHuman, bloqueado, silenciado
    expect(g.em_atendimento).toBe(3); // 3 claimed; a closed e a archived com dono ficam de fora
    expect(g.finalizados_hoje).toBe(2); // closed de hoje + resolved
    expect(g.sessoes_com_resposta).toBe(2);
    expect(g.tme_medio_segundos).toBe(360);
    expect(g.operadores.length).toBeGreaterThanOrEqual(2);
    expect(novo(GERENTE, ORG, true).na_fila).toBe(6); // com `automatico` na Fila: + 3 conversas do robô
  });
});

describe("com o interruptor de unidades ligado (matriz de 2 unidades)", () => {
  const PAPEIS_U: Array<[string, string]> = [
    ["gerente da unidade 1", GERENTE_U1],
    ["gerente da unidade 2", GERENTE_U2],
    ["admin", ADMIN_U],
    ["agente do departamento 1", AGENTE_D1],
    ["agente do departamento 2", AGENTE_D2],
    ["viewer", VIEWER_U],
  ];

  for (const [rotulo, user] of PAPEIS_U) {
    for (const [conjunto, inclui] of AUTOMATICO) {
      it(`${rotulo}, ${conjunto}: o painel devolve o que o corpo antigo dava`, () => {
        const atual = novo(user, ORG_U, inclui);
        if (user === AGENTE_D1 || user === AGENTE_D2 || user === VIEWER_U) {
          expect(atual).toMatchObject({ na_fila: 0, em_atendimento: 0, finalizados_hoje: 0, operadores: [] });
          return;
        }
        const anterior = antigo(user, ORG_U, inclui);
        expect({ ...atual, operadores: [] }).toEqual({ ...anterior, operadores: [] });
        for (const operador of atual.operadores) expect(anterior.operadores).toContainEqual(operador);
        if (user === ADMIN_U) expect(atual.operadores).toEqual(anterior.operadores);
      });
    }
  }

  it("o interruptor de fato recorta: o gerente da unidade 1 vê menos que o admin (a fixture não é trivial)", () => {
    const todas = novo(ADMIN_U, ORG_U, true);
    const u1 = novo(GERENTE_U1, ORG_U, true);
    expect(u1.na_fila + u1.em_atendimento + u1.finalizados_hoje).toBeLessThan(todas.na_fila + todas.em_atendimento + todas.finalizados_hoje);
    expect(todas.na_fila + todas.em_atendimento).toBeGreaterThan(0);
  });

  // O que sustenta o `coalesce(ct.*, false)` como cinto de segurança inalcançável: quem vê a conversa vê o contato.
  for (const [rotulo, user] of PAPEIS_U) {
    it(`${rotulo}: nenhuma conversa visível tem contato invisível`, () => {
      const orfas = Number(
        lastLine(
          sql(`${COMO(user)}
            select count(*) from public.conversations c
             where c.organization_id = '${ORG_U}'
               and not exists (select 1 from public.contacts ct where ct.id = c.contact_id);`),
        ),
      );
      expect(orfas).toBe(0);
    });
  }
});

describe("isolamento e acesso", () => {
  it("a organização vizinha não entra na conta, nem o gerente dela enxerga a ORG", () => {
    expect(novo(GERENTE_VIZ, ORG, true)).toMatchObject({ na_fila: 0, em_atendimento: 0, finalizados_hoje: 0 });
    expect(novo(GERENTE_VIZ, ORG_VIZ, false)).toMatchObject({ na_fila: 1, em_atendimento: 1 });
  });

  it("quem não é membro de organização nenhuma recebe zeros", () => {
    expect(novo(FORASTEIRO, ORG, true)).toMatchObject({ na_fila: 0, em_atendimento: 0, finalizados_hoje: 0, sessoes_com_resposta: 0 });
  });

  it("a chave anônima não alcança a função", () => {
    expect(() => sql(`set role anon; select public.fn_painel_supervisao('${ORG}'::uuid, false);`)).toThrow();
  });
});

describe("catraca de custo", () => {
  const def = () => sql(`select pg_get_functiondef('public.fn_painel_supervisao(uuid,boolean)'::regprocedure);`);

  it("o corpo não chama comando_da_conversa( — a leitura de contacts por linha não volta", () => {
    const corpo = def();
    // `(?<![a-z_])` porque `fn_comando_da_conversa(` TEM `comando_da_conversa(` como sufixo e é a função certa.
    expect(corpo).not.toMatch(/(?<![a-z_])comando_da_conversa\s*\(/);
    expect(corpo).toMatch(/fn_comando_da_conversa\s*\(/);
    expect(corpo).toMatch(/left join lateral public\.fn_travas_da_conversa\s*\(/i); // 0281: as travas sem a política de contacts por linha
  });

  it("o oráculo é mesmo o corpo antigo (senão a equivalência compararia a função com ela mesma)", () => {
    const antiga = sql(`select pg_get_functiondef('public.fn_painel_supervisao_antiga(uuid,boolean)'::regprocedure);`);
    expect(antiga).toMatch(/(?<![a-z_])comando_da_conversa\s*\(c\)/);
    expect(antiga).not.toMatch(/left join public\.contacts/i);
  });

  it("segue SECURITY INVOKER: o alcance vem da RLS de quem chama", () => {
    expect(sql(`select prosecdef from pg_proc where oid = 'public.fn_painel_supervisao(uuid,boolean)'::regprocedure;`)).toBe("f");
  });
});

describe("sabotagem: a fixture reprova uma função errada", () => {
  const sabotar = (de: string, para: string): Painel => {
    sql(`drop function if exists public.fn_painel_sabotado(uuid, boolean);`);
    const def = sql(`select pg_get_functiondef('public.fn_painel_supervisao(uuid,boolean)'::regprocedure);`);
    expect(def).toContain(de);
    sql(def.replace("fn_painel_supervisao", "fn_painel_sabotado").replace(de, para));
    return painel("fn_painel_sabotado", GERENTE, ORG, false);
  };
  const certo = () => antigo(GERENTE, ORG, false);

  it("(a) ignorar o force_human do contato diverge", () => {
    expect(sabotar("coalesce(tv.force_human, false)", "false")).not.toEqual(certo());
  });
  it("(b) ignorar o bloqueio do contato diverge", () => {
    expect(sabotar("coalesce(tv.is_blocked, false)", "false")).not.toEqual(certo());
  });
  it("(c) ignorar o silêncio do robô (bot_silenced_until) diverge", () => {
    expect(sabotar("c.bot_silenced_until,", "null::timestamptz,")).not.toEqual(certo());
  });
  it("(d) esquecer de excluir as terminais do 'em atendimento' diverge", () => {
    expect(sabotar("c.comando = 'humano' and c.status not in ('closed', 'archived')", "c.comando = 'humano'")).not.toEqual(certo());
  });
});
