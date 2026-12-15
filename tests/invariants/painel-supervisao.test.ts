import { beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql } from "./gov-helpers";

/**
 * fn_painel_supervisao — o painel de supervisão ao vivo (spec 72b, T0; migration 0271).
 *
 * ## Por que isto vive num invariante de banco
 *
 * O typecheck não vigia nome de RPC nem a conta que ela faz. Só o Postgres prova que a função conta o que as abas
 * contam, que o TME não mistura sessões e que ela herda a RLS de quem chama (é SECURITY INVOKER de propósito).
 *
 * ## O que se guarda aqui (um bloco por critério da spec)
 *
 * - CA-02 / CA-03  os contadores batem com o predicado da Fila e de "Em atendimento"; finalizada com dono não é atendimento.
 * - CA-04          "finalizados hoje" usa o DIA DA ORGANIZAÇÃO. A organização do teste fica em Pacific/Kiritimati (UTC+14),
 *                  que nunca coincide com o dia UTC: a sabotagem (trocar o fuso por UTC) reprova em qualquer hora do dia,
 *                  e não só na janela 00h–03h UTC que o fuso de São Paulo exigiria.
 * - CA-05 / CA-06  TME de 360 s; robô não conta; sessão sem resposta fica fora; a sessão nova tem TME próprio.
 * - CA-07          o TME vai para quem mandou a primeira resposta, não para o dono da conversa.
 * - CA-08          online e chats abertos por operador; viewer e membro revogado não aparecem; agent sem conversa aparece.
 * - CA-09          isolamento entre organizações, e a chave anônima é negada.
 * - CA-10          gerente restrito a uma unidade não conta a conversa de outra.
 * - CA-14          organização vazia: zeros e `null`, nunca erro nem `0` onde o certo é "sem medida".
 *
 * Tudo é relativo ao INÍCIO DO DIA da organização, lido do próprio relógio do banco: nada envelhece e nada depende da hora.
 */

const ORG = "5e5e0000-0000-4000-8000-000000000001"; // São Paulo
const ORG_VIZ = "5e5e0000-0000-4000-8000-000000000002";
const ORG_FUSO = "5e5e0000-0000-4000-8000-000000000003"; // Pacific/Kiritimati
const ORG_VAZIA = "5e5e0000-0000-4000-8000-000000000004";
const ORG_UNIDADES = "5e5e0000-0000-4000-8000-000000000005";
const ORGS = [ORG, ORG_VIZ, ORG_FUSO, ORG_VAZIA, ORG_UNIDADES];

const GERENTE = "5e5e1111-0000-4000-8000-000000000001";
const A1 = "5e5e1111-0000-4000-8000-000000000002";
const A2 = "5e5e1111-0000-4000-8000-000000000003";
const REVOGADO = "5e5e1111-0000-4000-8000-0000000000ff"; // agent que já saiu da organização
const A3 = "5e5e1111-0000-4000-8000-000000000004"; // agent sem nenhuma conversa
const VIEWER = "5e5e1111-0000-4000-8000-000000000005";
const GERENTE_VIZ = "5e5e1111-0000-4000-8000-000000000007";
const GERENTE_FUSO = "5e5e1111-0000-4000-8000-000000000008";
const GERENTE_VAZIA = "5e5e1111-0000-4000-8000-000000000009";
const GERENTE_U1 = "5e5e1111-0000-4000-8000-00000000000a"; // só a unidade 1
const ADMIN_U = "5e5e1111-0000-4000-8000-00000000000b";
const USUARIOS: Array<[string, string, string]> = [
  [GERENTE, ORG, "manager"],
  [A1, ORG, "agent"],
  [A2, ORG, "agent"],
  [A3, ORG, "agent"],
  [VIEWER, ORG, "viewer"],
  [GERENTE_VIZ, ORG_VIZ, "manager"],
  [GERENTE_FUSO, ORG_FUSO, "manager"],
  [GERENTE_VAZIA, ORG_VAZIA, "manager"],
  [GERENTE_U1, ORG_UNIDADES, "manager"],
  [ADMIN_U, ORG_UNIDADES, "admin"],
];

const SESSAO = (org: string) => `5e5e2222-0000-4000-8000-00000000000${ORGS.indexOf(org) + 1}`;
const UNIDADE_1 = "5e5e3333-0000-4000-8000-000000000001";
const UNIDADE_2 = "5e5e3333-0000-4000-8000-000000000002";
const DEPTO_1 = "5e5e3333-0000-4000-8000-000000000011";
const DEPTO_2 = "5e5e3333-0000-4000-8000-000000000012";

/** O início do dia da organização, calculado pelo relógio do banco no fuso dado. */
const inicio = (tz: string) => `(date_trunc('day', now() at time zone '${tz}') at time zone '${tz}')`;
const SP = inicio("America/Sao_Paulo");
const KIRI = inicio("Pacific/Kiritimati");

let seq = 0;
const uuid = (grupo: string) => `5e5e${grupo}-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

/** Insere um contato + uma conversa. `extra` são colunas adicionais da conversa. */
function conversa(org: string, opts: {
  status: string;
  dono?: string;
  mudouEm?: string; // expressão SQL
  contatoForcaHumano?: boolean;
  departamento?: string;
}): string {
  const contato = uuid("4444");
  const conv = uuid("5555");
  sql(`
    insert into public.contacts (id, organization_id, display_name, force_human)
      values ('${contato}', '${org}', 'Contato ${seq}', ${opts.contatoForcaHumano ? "true" : "false"});
    insert into public.conversations
      (id, organization_id, contact_id, channel_session_id, channel, status, status_changed_at, assigned_to_user_id, department_id)
      values ('${conv}', '${org}', '${contato}', '${SESSAO(org)}', 'whatsapp', '${opts.status}',
              ${opts.mudouEm ?? "now()"}, ${opts.dono ? `'${opts.dono}'` : "null"}, ${opts.departamento ? `'${opts.departamento}'` : "null"});
  `);
  return conv;
}

/** Uma sessão de atendimento (`demandas`) ligada à conversa, aberta em `abertaEm` (expressão SQL). */
function sessaoDeAtendimento(org: string, conv: string, abertaEm: string): string {
  const demanda = uuid("6666");
  sql(`
    insert into public.demandas (id, organization_id, contact_id, aberta_em)
      select '${demanda}', '${org}', c.contact_id, ${abertaEm} from public.conversations c where c.id = '${conv}';
    insert into public.demanda_conversas (organization_id, demanda_id, conversation_id)
      values ('${org}', '${demanda}', '${conv}');
  `);
  return demanda;
}

/** Uma mensagem de saída. `por` null = robô. */
function resposta(org: string, conv: string, enviadaEm: string, por: string | null): void {
  sql(`
    insert into public.messages
      (organization_id, conversation_id, channel_session_id, contact_id, type, direction, status, sent_via, sent_at, body, sent_by_user_id)
      select '${org}', c.id, c.channel_session_id, c.contact_id, 'text', 'outbound', 'sent', '${por ? "user" : "ai"}',
             ${enviadaEm}, 'resposta', ${por ? `'${por}'` : "null"}
        from public.conversations c where c.id = '${conv}';
  `);
}

type Operador = {
  user_id: string;
  online: boolean;
  chats_abertos: number;
  tme_medio_segundos: number | null;
  sessoes_com_resposta: number;
};
type Painel = {
  na_fila: number;
  em_atendimento: number;
  finalizados_hoje: number;
  tme_medio_segundos: number | null;
  sessoes_com_resposta: number;
  operadores: Operador[];
};

/** Chama a função como `authenticated`, com os claims do usuário (o mesmo que o PostgREST faz). */
function painelComo(userId: string, org: string, incluiAutomatico = false): Painel {
  const out = sql(`
    set role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);
    select public.fn_painel_supervisao('${org}'::uuid, ${incluiAutomatico});
  `);
  return JSON.parse(lastLine(out)) as Painel;
}

beforeAll(() => {
  // Idempotência por limpeza: a organização leva as linhas dela junto (cascade).
  sql(`
    delete from public.organizations where id in (${ORGS.map((o) => `'${o}'`).join(",")});
    delete from auth.users where id in (${USUARIOS.map(([id]) => `'${id}'`).join(",")}, '5e5e1111-0000-4000-8000-0000000000ff');
  `);
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name, timezone) values
      ('${ORG}', 'painel-sp', 'Painel SP', 'Painel SP', 'America/Sao_Paulo'),
      ('${ORG_VIZ}', 'painel-viz', 'Painel Vizinha', 'Painel Vizinha', 'America/Sao_Paulo'),
      ('${ORG_FUSO}', 'painel-fuso', 'Painel Fuso', 'Painel Fuso', 'Pacific/Kiritimati'),
      ('${ORG_VAZIA}', 'painel-vazia', 'Painel Vazia', 'Painel Vazia', 'America/Sao_Paulo'),
      ('${ORG_UNIDADES}', 'painel-unid', 'Painel Unidades', 'Painel Unidades', 'America/Sao_Paulo');
    update public.organizations set settings = settings || '{"unit_access":{"enabled":true}}'::jsonb where id = '${ORG_UNIDADES}';

    ${[...USUARIOS, [REVOGADO, ORG, "agent"] as [string, string, string]]
      .map(([id]) => `insert into auth.users (id, email) values ('${id}', 'painel-${String(id).slice(-4)}@invariant.test');`)
      .join("\n")}
    ${USUARIOS.map(
      ([id, org, role]) =>
        `insert into public.user_organizations (user_id, organization_id, role, accepted_at) values ('${id}', '${org}', '${role}', now());`,
    ).join("\n")}
    -- Um agent que já saiu da organização: não pode aparecer na tabela.
    insert into public.user_organizations (user_id, organization_id, role, accepted_at, revoked_at)
      values ('5e5e1111-0000-4000-8000-0000000000ff', '${ORG}', 'agent', now(), now());

    ${ORGS.map(
      (o, i) =>
        `insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
           values ('${SESSAO(o)}', '${o}', 'painel-${i}', '\\x00'::bytea);`,
    ).join("\n")}

    -- A1 está Online; A2 tem a linha mas Offline; A3 nem tem linha de presença.
    insert into public.attendant_availability (organization_id, user_id, is_available, last_heartbeat_at)
      values ('${ORG}', '${A1}', true, now()), ('${ORG}', '${A2}', false, now() - interval '2 hours');

    insert into public.organization_units (id, organization_id, name)
      values ('${UNIDADE_1}', '${ORG_UNIDADES}', 'Unidade 1'), ('${UNIDADE_2}', '${ORG_UNIDADES}', 'Unidade 2');
    insert into public.departments (id, organization_id, name, unit_id)
      values ('${DEPTO_1}', '${ORG_UNIDADES}', 'Depto 1', '${UNIDADE_1}'), ('${DEPTO_2}', '${ORG_UNIDADES}', 'Depto 2', '${UNIDADE_2}');
    insert into public.manager_units (organization_id, unit_id, user_id)
      values ('${ORG_UNIDADES}', '${UNIDADE_1}', '${GERENTE_U1}');
  `);
});

describe("CA-02 / CA-03: os contadores contam o que as abas contam", () => {
  let c: { semDono: string; forcaHumano: string; emAtendimento1: string; emAtendimento2: string; finalizadaComDono: string; ontem: string; arquivada: string; resolvida: string };

  beforeAll(() => {
    c = {
      // Sem dono, sem trava: o robô atende. Só entra na Fila quando a organização NÃO tem automático (p = true).
      semDono: conversa(ORG, { status: "open" }),
      // O contato pede gente: espera uma pessoa, entra na Fila nos dois casos.
      forcaHumano: conversa(ORG, { status: "open", contatoForcaHumano: true }),
      emAtendimento1: conversa(ORG, { status: "claimed", dono: A1 }),
      emAtendimento2: conversa(ORG, { status: "claimed", dono: A1 }),
      // Finalizada HOJE, com dono: é "finalizado hoje" e NÃO é "em atendimento" (CA-03).
      finalizadaComDono: conversa(ORG, { status: "closed", dono: A2, mudouEm: `${SP} + interval '1 minute'` }),
      // Finalizada ONTEM: fora de tudo.
      ontem: conversa(ORG, { status: "closed", dono: A2, mudouEm: `${SP} - interval '1 hour'` }),
      // Arquivada hoje: fora de tudo (limite declarado na spec, Q-3).
      arquivada: conversa(ORG, { status: "archived", mudouEm: `${SP} + interval '2 minutes'` }),
      // `resolved` hoje, sem dono: finalizada, não é Fila.
      resolvida: conversa(ORG, { status: "resolved", mudouEm: `${SP} + interval '3 minutes'` }),
    };
  });

  it("o status_changed_at gravado é o que a fixture pediu (a premissa do CA-04)", () => {
    const ok = sql(`select (status_changed_at < ${SP}) from public.conversations where id = '${c.ontem}'`);
    expect(ok).toBe("t");
  });

  it("Na fila bate com o predicado que o contador da Fila usa, nos dois estados da organização", () => {
    const esperado = (incluiAuto: boolean) =>
      Number(
        sql(`select count(*) from public.conversations c
              where c.organization_id = '${ORG}'
                and public.comando_da_conversa(c) = any (${incluiAuto ? "array['aguardando','automatico']" : "array['aguardando']"})`),
      );
    expect(esperado(false)).toBe(1);
    expect(esperado(true)).toBe(2);
    expect(painelComo(GERENTE, ORG, false).na_fila).toBe(esperado(false));
    expect(painelComo(GERENTE, ORG, true).na_fila).toBe(esperado(true));
  });

  it("Em atendimento são as conversas com dono que não estão finalizadas nem arquivadas", () => {
    expect(painelComo(GERENTE, ORG).em_atendimento).toBe(2);
  });

  it("finalizada com dono não é Em atendimento, mas é finalizada hoje (CA-03)", () => {
    const p = painelComo(GERENTE, ORG);
    // closed hoje (com dono) + resolved hoje = 2. A de ontem e a arquivada ficam de fora.
    expect(p.finalizados_hoje).toBe(2);
    expect(p.em_atendimento).toBe(2);
  });
});

describe("CA-04: finalizados hoje usam o dia da organização", () => {
  it("conta quem fechou depois do início do dia local e não conta quem fechou antes", () => {
    conversa(ORG_FUSO, { status: "closed", mudouEm: `${KIRI} + interval '1 minute'` }); // hoje, no fuso da organização
    conversa(ORG_FUSO, { status: "closed", mudouEm: `${KIRI} - interval '1 minute'` }); // ontem, no fuso da organização
    expect(painelComo(GERENTE_FUSO, ORG_FUSO).finalizados_hoje).toBe(1);
  });
});

describe("CA-05 / CA-06 / CA-07: o TME é por sessão", () => {
  let esperadoA1 = 0;

  beforeAll(() => {
    // Conversas ARQUIVADAS: não entram em nenhum contador, só nas sessões. Assim o TME é medido sozinho.
    // CA-05 e CA-07: a sessão abre aos 1 min; o robô responde aos 2 min (não conta); A1 responde aos 7 min = 360 s.
    // O dono da conversa é A2 (o TME tem de ir para A1, que respondeu, e não para A2).
    const conv1 = conversa(ORG, { status: "archived", dono: A2 });
    sessaoDeAtendimento(ORG, conv1, `${SP} + interval '1 minute'`);
    resposta(ORG, conv1, `${SP} + interval '2 minutes'`, null);
    resposta(ORG, conv1, `${SP} + interval '7 minutes'`, A1);
    esperadoA1 = 360;

    // Sessão sem resposta nenhuma: fica fora da média.
    const conv2 = conversa(ORG, { status: "archived" });
    sessaoDeAtendimento(ORG, conv2, `${SP} + interval '10 minutes'`);

    // Só o robô respondeu: não é resposta de pessoa, a sessão fica fora.
    const conv3 = conversa(ORG, { status: "archived" });
    sessaoDeAtendimento(ORG, conv3, `${SP} + interval '50 minutes'`);
    resposta(ORG, conv3, `${SP} + interval '52 minutes'`, null);

    // CA-06: duas sessões na MESMA conversa. A primeira (aos 20 min) nunca foi respondida; a segunda (aos 40 min)
    // foi respondida por A2 aos 43 min = 180 s. Sem o limite superior da janela, a resposta das 43 min
    // contaria também para a primeira sessão (1380 s) e a média sairia errada.
    const conv4 = conversa(ORG, { status: "archived" });
    sessaoDeAtendimento(ORG, conv4, `${SP} + interval '20 minutes'`);
    sessaoDeAtendimento(ORG, conv4, `${SP} + interval '40 minutes'`);
    resposta(ORG, conv4, `${SP} + interval '43 minutes'`, A2);

    // Sessão aberta ONTEM, respondida hoje: não é "aberta hoje", fica fora.
    const conv5 = conversa(ORG, { status: "archived" });
    sessaoDeAtendimento(ORG, conv5, `${SP} - interval '2 hours'`);
    resposta(ORG, conv5, `${SP} + interval '5 minutes'`, A1);
  });

  it("TME de 360 s; o robô não conta; a sessão sem resposta fica fora (CA-05)", () => {
    const p = painelComo(GERENTE, ORG);
    const a1 = p.operadores.find((o) => o.user_id === A1)!;
    expect(a1.tme_medio_segundos).toBe(esperadoA1);
    expect(a1.sessoes_com_resposta).toBe(1);
  });

  it("a sessão nova tem TME próprio e a resposta dela não vai para a anterior (CA-06)", () => {
    const p = painelComo(GERENTE, ORG);
    const a2 = p.operadores.find((o) => o.user_id === A2)!;
    expect(a2.tme_medio_segundos).toBe(180);
    expect(a2.sessoes_com_resposta).toBe(1);
    // Duas sessões com resposta (a de A1 e a de A2); a média é (360 + 180) / 2.
    expect(p.sessoes_com_resposta).toBe(2);
    expect(p.tme_medio_segundos).toBe(270);
  });

  it("o TME vai para quem mandou a primeira resposta, não para o dono da conversa (CA-07)", () => {
    const p = painelComo(GERENTE, ORG);
    // O dono da conversa da primeira sessão é A2, mas quem respondeu foi A1.
    expect(p.operadores.find((o) => o.user_id === A1)!.sessoes_com_resposta).toBe(1);
    expect(p.operadores.find((o) => o.user_id === A2)!.sessoes_com_resposta).toBe(1);
  });
});

describe("CA-08: a tabela de operadores", () => {
  it("online e chats abertos por pessoa; quem não tem conversa aparece; viewer e membro revogado não", () => {
    const p = painelComo(GERENTE, ORG);
    const por = new Map(p.operadores.map((o) => [o.user_id, o]));
    expect(por.get(A1)).toMatchObject({ online: true, chats_abertos: 2 });
    expect(por.get(A2)).toMatchObject({ online: false, chats_abertos: 0 }); // a finalizada com dono não é chat aberto
    expect(por.get(A3)).toMatchObject({ online: false, chats_abertos: 0 }); // sem linha de presença: Offline, não erro
    expect(por.has(GERENTE)).toBe(true);
    expect(por.has(VIEWER)).toBe(false);
    expect(por.has(REVOGADO)).toBe(false);
    expect(p.operadores.map((o) => o.user_id).sort()).toEqual([GERENTE, A1, A2, A3].sort());
  });
});

describe("CA-09: isolamento entre organizações e a chave anônima", () => {
  beforeAll(() => {
    // A vizinha tem uma conversa na Fila: se vazar, o número do painel muda.
    conversa(ORG_VIZ, { status: "open", contatoForcaHumano: true });
  });

  it("quem é da organização A pedindo a B recebe zeros, e não os dados dela", () => {
    const p = painelComo(GERENTE, ORG_VIZ);
    expect(p).toMatchObject({ na_fila: 0, em_atendimento: 0, finalizados_hoje: 0, operadores: [] });
  });

  it("a vizinha enxerga a própria Fila e nada da organização A", () => {
    const p = painelComo(GERENTE_VIZ, ORG_VIZ);
    expect(p.na_fila).toBe(1);
    expect(painelComo(GERENTE_VIZ, ORG).na_fila).toBe(0);
  });

  it("anon é negada: a função não é executável pela chave que vai para o browser", () => {
    expect(() =>
      sql(`set role anon; select public.fn_painel_supervisao('${ORG}'::uuid, false);`),
    ).toThrow(/permission denied for function fn_painel_supervisao/i);
  });

  it("as duas origens de EXECUTE foram revogadas: PUBLIC não executa", () => {
    const quem = sql(`
      select string_agg(grantee, ',' order by grantee) from (
        select coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') as grantee
          from pg_proc p, aclexplode(p.proacl) a
         where p.oid = 'public.fn_painel_supervisao(uuid, boolean)'::regprocedure and a.privilege_type = 'EXECUTE') t`);
    expect(quem.split(",").sort()).toEqual(["authenticated", "postgres", "service_role"].sort());
  });
});

describe("CA-10: o alcance de quem vê vem da RLS", () => {
  beforeAll(() => {
    conversa(ORG_UNIDADES, { status: "open", contatoForcaHumano: true, departamento: DEPTO_1 });
    conversa(ORG_UNIDADES, { status: "open", contatoForcaHumano: true, departamento: DEPTO_2 });
  });

  it("o gerente restrito à unidade 1 não conta a conversa da unidade 2", () => {
    expect(painelComo(GERENTE_U1, ORG_UNIDADES).na_fila).toBe(1);
  });

  it("quem tem alcance total (admin) conta as duas", () => {
    expect(painelComo(ADMIN_U, ORG_UNIDADES).na_fila).toBe(2);
  });
});

describe("CA-14: organização vazia", () => {
  it("devolve zeros, TME nulo e a lista de pessoas, sem erro", () => {
    const p = painelComo(GERENTE_VAZIA, ORG_VAZIA);
    expect(p).toMatchObject({
      na_fila: 0,
      em_atendimento: 0,
      finalizados_hoje: 0,
      tme_medio_segundos: null,
      sessoes_com_resposta: 0,
    });
    expect(p.operadores.map((o) => o.user_id)).toEqual([GERENTE_VAZIA]);
    expect(p.operadores[0]).toMatchObject({ online: false, chats_abertos: 0, tme_medio_segundos: null, sessoes_com_resposta: 0 });
  });
});
