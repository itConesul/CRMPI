import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql } from "./gov-helpers";

/**
 * fn_contadores_por_comando — os contadores da caixa numa passada (migration 0275; #72, decisão do dono em 2026-12-15).
 *
 * ## O que se guarda aqui
 *
 * A função existe para parar de ler `contacts` por conversa. Isso só vale se o RESULTADO não mudar: a oráculo é a conta
 * antiga, `comando_da_conversa(c)` linha a linha, feita no MESMO papel e sob a mesma RLS. Cada bloco prende uma coisa:
 *
 * - **equivalência por papel**  gerente, agente, viewer e admin recebem o que a conta antiga daria a eles (a RLS decide o
 *                                alcance; a função não pode mudá-lo). Com contato `force_human`, bloqueado, bot silenciado,
 *                                e conversa com dono finalizada (conta como `humano`, mas não como
 *                                "em atendimento").
 * - **os dois conjuntos da Fila**  `p_comandos_fila` vem da rota (`comandosDaFila`): com e sem automático na organização.
 * - **isolamento**              a organização vizinha não vaza, e quem não é membro recebe zeros.
 * - **anon negado**             a chave anônima não alcança a função.
 * - **catraca de custo**        o corpo não pode voltar a chamar `comando_da_conversa(` (a leitura de `contacts` por linha).
 * - **sabotagem**               uma cópia da função com a trava errada DIVERGE do oráculo: prova que a fixture distingue o
 *                                certo do errado, em vez de comparar zero com zero.
 *
 * Não coberto aqui, e declarado: contato INVISÍVEL a quem chama (o P1b, #337, que torna a política de `contacts` dependente
 * de negócios e conversas, ainda não está na `develop`; `contact_id` é NOT NULL, então "sem contato" não existe). Pelo
 * `coalesce`, o invisível conta como "sem trava" nos dois caminhos; a equivalência dele fica para quando o #337 entrar.
 */

const ORG = "c0c00000-0000-4000-8000-000000000001";
const ORG_VIZ = "c0c00000-0000-4000-8000-000000000002";
const GERENTE = "c0c01111-0000-4000-8000-000000000001";
const AGENTE = "c0c01111-0000-4000-8000-000000000002";
const OUTRO_AGENTE = "c0c01111-0000-4000-8000-000000000003";
const VIEWER = "c0c01111-0000-4000-8000-000000000004";
const ADMIN = "c0c01111-0000-4000-8000-000000000005";
const GERENTE_VIZ = "c0c01111-0000-4000-8000-000000000006";
const FORASTEIRO = "c0c01111-0000-4000-8000-000000000007"; // sem vínculo com nenhuma organização
const USUARIOS: Array<[string, string | null, string]> = [
  [GERENTE, ORG, "manager"],
  [AGENTE, ORG, "agent"],
  [OUTRO_AGENTE, ORG, "agent"],
  [VIEWER, ORG, "viewer"],
  [ADMIN, ORG, "admin"],
  [GERENTE_VIZ, ORG_VIZ, "manager"],
  [FORASTEIRO, null, "viewer"],
];
const SESSAO = (org: string) => `c0c02222-0000-4000-8000-00000000000${org === ORG ? 1 : 2}`;

let seq = 0;
const uuid = (g: string) => `c0c0${g}-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

function conversa(org: string, o: {
  status: string;
  dono?: string;
  forceHuman?: boolean;
  bloqueado?: boolean;
  silenciadoAte?: string; // expressão SQL
}): void {
  const contato = uuid("4444");
  sql(`insert into public.contacts (id, organization_id, display_name, force_human, is_blocked)
         values ('${contato}', '${org}', 'Contato ${seq}', ${o.forceHuman ? "true" : "false"}, ${o.bloqueado ? "true" : "false"});`);
  sql(`insert into public.conversations
         (id, organization_id, contact_id, channel_session_id, channel, status, assigned_to_user_id, bot_silenced_until)
         values ('${uuid("5555")}', '${org}', '${contato}', '${SESSAO(org)}', 'whatsapp',
                 '${o.status}', ${o.dono ? `'${o.dono}'` : "null"}, ${o.silenciadoAte ?? "null"});`);
}

type Contadores = { fila: number; automatico: number; attending: number };

const COMO = (user: string) => `
  set role authenticated;
  select set_config('request.jwt.claims', '{"sub":"${user}"}', false);`;
const ARRAY = (cs: string[]) => `array[${cs.map((c) => `'${c}'`).join(",")}]::text[]`;

/** A função nova, como o PostgREST a chamaria. */
function novo(user: string, org: string, fila: string[]): Contadores {
  return JSON.parse(lastLine(sql(`${COMO(user)} select public.fn_contadores_por_comando('${org}'::uuid, ${ARRAY(fila)});`)));
}

/** O ORÁCULO: a conta que a rota fazia antes, `comando_da_conversa(c)` por linha, sob a mesma RLS. */
function antigo(user: string, org: string, fila: string[], funcao = "public.comando_da_conversa(c)"): Contadores {
  return JSON.parse(
    lastLine(
      sql(`${COMO(user)}
        select jsonb_build_object(
          'fila',       count(*) filter (where ${funcao} = any (${ARRAY(fila)})),
          'automatico', count(*) filter (where ${funcao} = 'automatico'),
          'attending',  count(*) filter (where ${funcao} = 'humano' and c.status not in ('closed','archived'))
        ) from public.conversations c where c.organization_id = '${org}';`),
    ),
  );
}

const SEM_AUTOMATICO_NA_ORG = ["aguardando", "automatico"]; // org sem robô: comandosDaFila(false)
const COM_AUTOMATICO_NA_ORG = ["aguardando"]; // comandosDaFila(true | undefined)

beforeAll(() => {
  sql(`
    delete from public.organizations where id in ('${ORG}', '${ORG_VIZ}');
    delete from auth.users where id in (${USUARIOS.map(([id]) => `'${id}'`).join(",")});
  `);
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG}', 'contadores-a', 'Contadores A', 'Contadores A'),
      ('${ORG_VIZ}', 'contadores-b', 'Contadores B', 'Contadores B');
    ${USUARIOS.map(([id]) => `insert into auth.users (id, email) values ('${id}', 'cnt-${String(id).slice(-4)}@invariant.test');`).join("\n")}
    ${USUARIOS.filter(([, org]) => org)
      .map(([id, org, role]) => `insert into public.user_organizations (user_id, organization_id, role, accepted_at) values ('${id}', '${org}', '${role}', now());`)
      .join("\n")}
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values
      ('${SESSAO(ORG)}', '${ORG}', 'cnt-a', '\\x00'::bytea), ('${SESSAO(ORG_VIZ)}', '${ORG_VIZ}', 'cnt-b', '\\x00'::bytea);
  `);

  // Sem dono, sem trava: o robô atende (`automatico`).
  conversa(ORG, { status: "open" });
  conversa(ORG, { status: "pending" });
  // Travas que mandam para a Fila humana (`aguardando`).
  conversa(ORG, { status: "open", forceHuman: true });
  conversa(ORG, { status: "open", bloqueado: true });
  conversa(ORG, { status: "open", silenciadoAte: "now() + interval '1 hour'" });
  conversa(ORG, { status: "open", silenciadoAte: "now() - interval '1 hour'" }); // silêncio vencido: volta ao automático
  // Com dono: `humano`; finalizada com dono é `humano` mas NÃO é "em atendimento".
  conversa(ORG, { status: "claimed", dono: AGENTE });
  conversa(ORG, { status: "claimed", dono: AGENTE, forceHuman: true }); // dono vence a trava
  conversa(ORG, { status: "claimed", dono: OUTRO_AGENTE });
  conversa(ORG, { status: "closed", dono: AGENTE });
  conversa(ORG, { status: "archived", dono: OUTRO_AGENTE });
  // Encerradas sem dono.
  conversa(ORG, { status: "closed" });
  conversa(ORG, { status: "resolved" });
  // A vizinha: não pode aparecer em nenhuma conta da ORG.
  conversa(ORG_VIZ, { status: "open", forceHuman: true });
  conversa(ORG_VIZ, { status: "claimed", dono: GERENTE_VIZ });
});

afterAll(() => {
  sql(`drop function if exists public.fn_contadores_sabotada(uuid, text[]);`);
});

describe("equivalência por papel: a função devolve o que a conta antiga dava", () => {
  for (const [rotulo, user] of [["gerente", GERENTE], ["admin", ADMIN], ["agente", AGENTE], ["outro agente", OUTRO_AGENTE], ["viewer", VIEWER]] as const) {
    for (const [conjunto, fila] of [["org com automático", COM_AUTOMATICO_NA_ORG], ["org sem automático", SEM_AUTOMATICO_NA_ORG]] as const) {
      it(`${rotulo}, ${conjunto}`, () => {
        expect(novo(user, ORG, fila)).toEqual(antigo(user, ORG, fila));
      });
    }
  }

  it("a fixture não compara zero com zero: o gerente vê números distintos e não nulos em cada contador", () => {
    const g = novo(GERENTE, ORG, COM_AUTOMATICO_NA_ORG);
    expect(g.fila).toBe(3); // forceHuman, bloqueado, silenciado
    expect(g.automatico).toBe(3); // open, pending, silêncio vencido
    expect(g.attending).toBe(3); // 3 claimed; a closed e a archived com dono ficam de fora
    expect(novo(GERENTE, ORG, SEM_AUTOMATICO_NA_ORG).fila).toBe(6);
  });
});

describe("isolamento e acesso", () => {
  it("a organização vizinha não entra na conta, nem o gerente dela enxerga a ORG", () => {
    expect(novo(GERENTE_VIZ, ORG, SEM_AUTOMATICO_NA_ORG)).toEqual({ fila: 0, automatico: 0, attending: 0 });
    expect(novo(GERENTE_VIZ, ORG_VIZ, COM_AUTOMATICO_NA_ORG)).toEqual({ fila: 1, automatico: 0, attending: 1 });
  });

  it("quem não é membro de organização nenhuma recebe zeros", () => {
    expect(novo(FORASTEIRO, ORG, SEM_AUTOMATICO_NA_ORG)).toEqual({ fila: 0, automatico: 0, attending: 0 });
  });

  it("a chave anônima não alcança a função", () => {
    expect(() => sql(`set role anon; select public.fn_contadores_por_comando('${ORG}'::uuid, ${ARRAY(COM_AUTOMATICO_NA_ORG)});`)).toThrow();
  });
});

describe("catraca de custo", () => {
  it("o corpo não chama comando_da_conversa( — a leitura de contacts por linha não volta", () => {
    const corpo = sql(`select pg_get_functiondef('public.fn_contadores_por_comando(uuid,text[])'::regprocedure);`);
    // `(?<![a-z_])` porque `fn_comando_da_conversa(` TEM `comando_da_conversa(` como sufixo e é a função certa.
    expect(corpo).not.toMatch(/(?<![a-z_])comando_da_conversa\s*\(/);
    expect(corpo).toMatch(/fn_comando_da_conversa\s*\(/);
    expect(corpo).toMatch(/left join public\.contacts/i);
  });

  it("é SECURITY INVOKER: o alcance vem da RLS de quem chama", () => {
    expect(sql(`select prosecdef from pg_proc where oid = 'public.fn_contadores_por_comando(uuid,text[])'::regprocedure;`)).toBe("f");
  });
});

describe("sabotagem: a fixture reprova uma função errada", () => {
  const sabotar = (de: string, para: string) => {
    sql(`drop function if exists public.fn_contadores_sabotada(uuid, text[]);`);
    const def = sql(`select pg_get_functiondef('public.fn_contadores_por_comando(uuid,text[])'::regprocedure);`);
    expect(def).toContain(de);
    sql(def.replace("fn_contadores_por_comando", "fn_contadores_sabotada").replace(de, para));
    return JSON.parse(lastLine(sql(`${COMO(GERENTE)} select public.fn_contadores_sabotada('${ORG}'::uuid, ${ARRAY(COM_AUTOMATICO_NA_ORG)});`))) as Contadores;
  };
  const certo = () => antigo(GERENTE, ORG, COM_AUTOMATICO_NA_ORG);

  it("(a) ignorar o force_human do contato diverge", () => {
    expect(sabotar("coalesce(ct.force_human, false)", "false")).not.toEqual(certo());
  });
  it("(b) ignorar o bloqueio do contato diverge", () => {
    expect(sabotar("coalesce(ct.is_blocked, false)", "false")).not.toEqual(certo());
  });
  it("(c) ignorar o silêncio do robô (bot_silenced_until) diverge", () => {
    expect(sabotar("c.bot_silenced_until,", "null::timestamptz,")).not.toEqual(certo());
  });
  it("(d) esquecer de excluir as terminais do 'em atendimento' diverge", () => {
    expect(sabotar("and status not in ('closed', 'archived')", "")).not.toEqual(certo());
  });
});
