import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql } from "./gov-helpers";

/**
 * TME no expediente (migration 0282; #72, decisão do dono de 2026-12-18, CA-16).
 *
 * Duas camadas:
 *
 * 1. `fn_segundos_no_expediente`, a função pura (sem tabela): a interseção entre dois instantes e o expediente semanal
 *    `{ timezone, windows[{ dow, start, end }] }`, com virada de dia, no fuso do expediente, e NULL (= "sem expediente") para o que
 *    não é um expediente válido. Os números esperados são contas de cabeça, não a saída da função colada de volta.
 * 2. `fn_painel_supervisao`: o TME corrido NÃO muda; o TME no expediente aparece ao lado e cai no corrido sem expediente válido.
 *
 * Feriados não são modelados (não há calendário da organização): o desenho está em
 * docs/specs/sdd/72b-painel-de-supervisao/06-tme-no-expediente.md.
 */

const SP = "America/Sao_Paulo";
const expediente = (windows: Array<[number, string, string]>, tz?: string) =>
  JSON.stringify({ ...(tz ? { timezone: tz } : {}), windows: windows.map(([dow, start, end]) => ({ dow, start, end })) });

/** Segundos no expediente, ou `null`. Os instantes vão com offset explícito (Brasil sem horário de verão: -03 em São Paulo, -04 em Manaus). */
function seg(horario: string, de: string, ate: string, fusoPadrao = SP): number | null {
  const v = lastLine(
    sql(`select coalesce(public.fn_segundos_no_expediente('${horario}'::jsonb, '${de}'::timestamptz, '${ate}'::timestamptz, '${fusoPadrao}')::text, 'NULO');`),
  );
  return v === "NULO" ? null : Number(v);
}

const SEG_A_SEX = expediente([
  [1, "08:00", "18:00"],
  [2, "08:00", "18:00"],
  [3, "08:00", "18:00"],
  [4, "08:00", "18:00"],
  [5, "08:00", "18:00"],
]);

describe("fn_segundos_no_expediente: a interseção com o expediente", () => {
  it("CA-16: aberta às 17:50, respondida às 08:10 do dia seguinte, expediente 08–18: 20 min no expediente, 14 h 20 corridas", () => {
    // Segunda 2026-12-14 17:50 → terça 2026-12-15 08:10 (São Paulo, -03).
    expect(seg(SEG_A_SEX, "2026-12-14 17:50-03", "2026-12-15 08:10-03")).toBe(20 * 60);
    expect(Number(lastLine(sql(`select extract(epoch from ('2026-12-15 08:10-03'::timestamptz - '2026-12-14 17:50-03'::timestamptz));`)))).toBe(14 * 3600 + 20 * 60);
  });

  it("CA-16b: sexta 17:50 até segunda 08:10, janelas só de segunda a sexta: 20 min (o fim de semana não conta)", () => {
    expect(seg(SEG_A_SEX, "2026-12-18 17:50-03", "2026-12-21 08:10-03")).toBe(20 * 60);
  });

  it("dentro de uma janela só: o intervalo inteiro", () => {
    expect(seg(SEG_A_SEX, "2026-12-14 09:00-03", "2026-12-14 09:45-03")).toBe(45 * 60);
  });

  it("inteiro fora do expediente: zero (e não NULL: há expediente, o intervalo é que caiu fora)", () => {
    expect(seg(SEG_A_SEX, "2026-12-14 19:00-03", "2026-12-14 23:00-03")).toBe(0);
    expect(seg(SEG_A_SEX, "2026-12-19 10:00-03", "2026-12-19 12:00-03")).toBe(0); // sábado
  });

  it("CA-16c: janela com virada de dia (22:00–06:00, que pertence à segunda): 23:00 → 01:00 conta 2 h; 07:00 → 08:00 conta 0", () => {
    const noturno = expediente([[1, "22:00", "06:00"]]);
    expect(seg(noturno, "2026-12-14 23:00-03", "2026-12-15 01:00-03")).toBe(2 * 3600);
    expect(seg(noturno, "2026-12-15 07:00-03", "2026-12-15 08:00-03")).toBe(0);
  });

  it("janelas que se sobrepõem não contam em dobro", () => {
    const duplicado = expediente([[1, "08:00", "18:00"], [1, "08:00", "18:00"], [1, "12:00", "20:00"]]);
    // União: 08:00–20:00 = 12 h num dia.
    expect(seg(duplicado, "2026-12-14 00:00-03", "2026-12-15 00:00-03")).toBe(12 * 3600);
  });

  it("CA-16e: o resultado segue o fuso do expediente, não o do servidor nem o padrão", () => {
    // 08:00–12:00 em São Paulo (-03) são 07:00–11:00 em Manaus (-04). O expediente 08–18 de Manaus só começa às 09:00 em São Paulo.
    const manaus = expediente([[1, "08:00", "18:00"]], "America/Manaus");
    const saoPaulo = expediente([[1, "08:00", "18:00"]], SP);
    expect(seg(manaus, "2026-12-14 08:00-03", "2026-12-14 12:00-03")).toBe(3 * 3600); // 07:00–11:00 em Manaus: conta 08:00–11:00
    expect(seg(saoPaulo, "2026-12-14 08:00-03", "2026-12-14 12:00-03")).toBe(4 * 3600);
    // Sem `timezone` no expediente, vale o fuso padrão recebido.
    const semFuso = expediente([[1, "08:00", "18:00"]]);
    expect(seg(semFuso, "2026-12-14 08:00-03", "2026-12-14 12:00-03", "America/Manaus")).toBe(3 * 3600);
    expect(seg(semFuso, "2026-12-14 08:00-03", "2026-12-14 12:00-03", SP)).toBe(4 * 3600);
  });

  it("CA-16d: sem expediente válido a resposta é NULL (o corrido assume): ausente, vazio, janela torta, fuso desconhecido", () => {
    expect(lastLine(sql(`select public.fn_segundos_no_expediente(null, now() - interval '1 hour', now(), '${SP}') is null;`))).toBe("t");
    expect(seg(expediente([]), "2026-12-14 09:00-03", "2026-12-14 10:00-03")).toBeNull();
    expect(seg('{"windows":[{"dow":"x","start":"08:00","end":"18:00"}]}', "2026-12-14 09:00-03", "2026-12-14 10:00-03")).toBeNull();
    expect(seg('{"windows":[{"dow":9,"start":"08:00","end":"18:00"}]}', "2026-12-14 09:00-03", "2026-12-14 10:00-03")).toBeNull();
    expect(seg('{"windows":[{"dow":1,"start":"8h","end":"18:00"}]}', "2026-12-14 09:00-03", "2026-12-14 10:00-03")).toBeNull();
    expect(seg('{"timezone":"Marte/Olimpo","windows":[{"dow":1,"start":"08:00","end":"18:00"}]}', "2026-12-14 09:00-03", "2026-12-14 10:00-03")).toBeNull();
    expect(seg('"texto"', "2026-12-14 09:00-03", "2026-12-14 10:00-03")).toBeNull();
  });

  it("uma janela torta invalida o expediente inteiro (não vira meio expediente)", () => {
    const misto = '{"windows":[{"dow":1,"start":"08:00","end":"18:00"},{"dow":2,"start":"99:00","end":"18:00"}]}';
    expect(seg(misto, "2026-12-14 09:00-03", "2026-12-14 10:00-03")).toBeNull();
  });

  it("intervalo vazio ou invertido: zero", () => {
    expect(seg(SEG_A_SEX, "2026-12-14 10:00-03", "2026-12-14 10:00-03")).toBe(0);
    expect(seg(SEG_A_SEX, "2026-12-14 11:00-03", "2026-12-14 10:00-03")).toBe(0);
  });
});

describe("superfície da função", () => {
  const OID = "'public.fn_segundos_no_expediente(jsonb,timestamptz,timestamptz,text)'::regprocedure";

  it("é pura: não lê tabela nenhuma e não é volátil", () => {
    const corpo = sql(`select prosrc from pg_proc where oid = ${OID};`);
    expect(corpo).not.toMatch(/public\./);
    expect(corpo).not.toMatch(/\bfrom\s+(organizations|conversations|demandas|messages|contacts)\b/i);
    expect(sql(`select provolatile from pg_proc where oid = ${OID};`)).not.toBe("v");
  });

  it("anon e PUBLIC não executam; search_path fixo; SECURITY INVOKER", () => {
    expect(sql(`select has_function_privilege('anon', ${OID}, 'execute');`)).toBe("f");
    expect(sql(`select has_function_privilege('authenticated', ${OID}, 'execute');`)).toBe("t");
    expect(sql(`select count(*) from information_schema.routine_privileges where routine_name = 'fn_segundos_no_expediente' and grantee = 'PUBLIC';`)).toBe("0");
    expect(sql(`select coalesce(proconfig::text, '') from pg_proc where oid = ${OID};`)).toMatch(/search_path=public/);
    expect(sql(`select prosecdef from pg_proc where oid = ${OID};`)).toBe("f");
  });
});

// ── a camada do painel ───────────────────────────────────────────────────────

const ORG_COM = "c2c20000-0000-4000-8000-000000000001"; // expediente que cobre os primeiros 4 min do dia
const ORG_SEM = "c2c20000-0000-4000-8000-000000000002"; // sem expediente
const ORG_TORTO = "c2c20000-0000-4000-8000-000000000003"; // expediente torto
const GERENTE_COM = "c2c21111-0000-4000-8000-000000000001";
const GERENTE_SEM = "c2c21111-0000-4000-8000-000000000002";
const GERENTE_TORTO = "c2c21111-0000-4000-8000-000000000003";
const AGENTE_COM = "c2c21111-0000-4000-8000-000000000004";
const AGENTE_SEM = "c2c21111-0000-4000-8000-000000000005";
const AGENTE_TORTO = "c2c21111-0000-4000-8000-000000000006";
const SESSAO = (org: string) => `c2c22222-0000-4000-8000-00000000000${org === ORG_COM ? 1 : org === ORG_SEM ? 2 : 3}`;
const SP_INICIO = `(date_trunc('day', now() at time zone '${SP}') at time zone '${SP}')`;

const USUARIOS: Array<[string, string, string]> = [
  [GERENTE_COM, ORG_COM, "manager"],
  [AGENTE_COM, ORG_COM, "agent"],
  [GERENTE_SEM, ORG_SEM, "manager"],
  [AGENTE_SEM, ORG_SEM, "agent"],
  [GERENTE_TORTO, ORG_TORTO, "manager"],
  [AGENTE_TORTO, ORG_TORTO, "agent"],
];

let seq = 0;
const uuid = (g: string) => `c2c2${g}-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

/** Uma sessão aberta hoje às 00:01 e respondida por `por` seis minutos depois: TME corrido de 360 s. */
function sessao(org: string, por: string): void {
  const contato = uuid("4444");
  const conv = uuid("5555");
  const demanda = uuid("6666");
  sql(`
    insert into public.contacts (id, organization_id, display_name) values ('${contato}', '${org}', 'Contato ${seq}');
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, channel, status, assigned_to_user_id)
      values ('${conv}', '${org}', '${contato}', '${SESSAO(org)}', 'whatsapp', 'claimed', '${por}');
    insert into public.demandas (id, organization_id, contact_id, aberta_em) values ('${demanda}', '${org}', '${contato}', ${SP_INICIO} + interval '1 minute');
    insert into public.demanda_conversas (organization_id, demanda_id, conversation_id) values ('${org}', '${demanda}', '${conv}');
    insert into public.messages (organization_id, conversation_id, channel_session_id, contact_id, type, direction, status, sent_via, sent_at, body, sent_by_user_id)
      values ('${org}', '${conv}', '${SESSAO(org)}', '${contato}', 'text', 'outbound', 'sent', 'user', ${SP_INICIO} + interval '7 minutes', 'resposta', '${por}');`);
}

type Painel = {
  tme_medio_segundos: number | null;
  tme_expediente_medio_segundos: number | null;
  expediente_configurado: boolean;
  sessoes_com_resposta: number;
  operadores: Array<{ user_id: string; tme_medio_segundos: number | null; tme_expediente_medio_segundos: number | null }>;
};

function painel(user: string, org: string): Painel {
  return JSON.parse(
    lastLine(sql(`set role authenticated; select set_config('request.jwt.claims', '{"sub":"${user}"}', false);
      select public.fn_painel_supervisao('${org}'::uuid, false);`)),
  );
}

beforeAll(() => {
  sql(`
    delete from public.organizations where id in ('${ORG_COM}', '${ORG_SEM}', '${ORG_TORTO}');
    delete from auth.users where id in (${USUARIOS.map(([id]) => `'${id}'`).join(",")});
  `);
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name, timezone) values
      ('${ORG_COM}', 'tme-com', 'TME com', 'TME com', '${SP}'),
      ('${ORG_SEM}', 'tme-sem', 'TME sem', 'TME sem', '${SP}'),
      ('${ORG_TORTO}', 'tme-torto', 'TME torto', 'TME torto', '${SP}');
    -- Expediente de hoje (o dia da semana de São Paulo agora) das 00:00 às 00:04: cobre 00:01–00:04 dos 00:01–00:07 da sessão.
    update public.organizations set settings = settings || jsonb_build_object('business_hours', jsonb_build_object(
        'timezone', '${SP}',
        'windows', jsonb_build_array(jsonb_build_object('dow', extract(dow from now() at time zone '${SP}')::int, 'start', '00:00', 'end', '00:04'))))
      where id = '${ORG_COM}';
    update public.organizations set settings = settings || '{"business_hours":{"windows":[{"dow":"x","start":"08:00","end":"18:00"}]}}'::jsonb where id = '${ORG_TORTO}';
    ${USUARIOS.map(([id]) => `insert into auth.users (id, email) values ('${id}', 'tme-${String(id).slice(-4)}@invariant.test');`).join("\n")}
    ${USUARIOS.map(([id, org, role]) => `insert into public.user_organizations (user_id, organization_id, role, accepted_at) values ('${id}', '${org}', '${role}', now());`).join("\n")}
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values
      ('${SESSAO(ORG_COM)}', '${ORG_COM}', 'tme-a', '\\x00'::bytea), ('${SESSAO(ORG_SEM)}', '${ORG_SEM}', 'tme-b', '\\x00'::bytea),
      ('${SESSAO(ORG_TORTO)}', '${ORG_TORTO}', 'tme-c', '\\x00'::bytea);
  `);
  sessao(ORG_COM, AGENTE_COM);
  sessao(ORG_SEM, AGENTE_SEM);
  sessao(ORG_TORTO, AGENTE_TORTO);
});

afterAll(() => {
  sql(`delete from public.organizations where id in ('${ORG_COM}', '${ORG_SEM}', '${ORG_TORTO}');`);
});

describe("fn_painel_supervisao: o TME corrido não muda e o do expediente vem ao lado", () => {
  it("com expediente: 360 s corridos e 180 s no expediente (00:01–00:04), geral e por operador", () => {
    const p = painel(GERENTE_COM, ORG_COM);
    expect(p.expediente_configurado).toBe(true);
    expect(p.sessoes_com_resposta).toBe(1);
    expect(p.tme_medio_segundos).toBe(360);
    expect(p.tme_expediente_medio_segundos).toBe(180);
    const op = p.operadores.find((o) => o.user_id === AGENTE_COM);
    expect(op?.tme_medio_segundos).toBe(360);
    expect(op?.tme_expediente_medio_segundos).toBe(180);
  });

  it("sem expediente: o do expediente é o corrido, e a tela é avisada de que não há expediente", () => {
    const p = painel(GERENTE_SEM, ORG_SEM);
    expect(p.expediente_configurado).toBe(false);
    expect(p.tme_medio_segundos).toBe(360);
    expect(p.tme_expediente_medio_segundos).toBe(360);
    expect(p.operadores.find((o) => o.user_id === AGENTE_SEM)?.tme_expediente_medio_segundos).toBe(360);
  });

  it("expediente torto: falha aberta, igual a não ter expediente", () => {
    const p = painel(GERENTE_TORTO, ORG_TORTO);
    expect(p.expediente_configurado).toBe(false);
    expect(p.tme_medio_segundos).toBe(360);
    expect(p.tme_expediente_medio_segundos).toBe(360);
  });

  it("a organização com expediente não contamina a vizinha sem ele", () => {
    // Cada gerente só enxerga a sua; a conta usa o expediente da organização pedida.
    expect(painel(GERENTE_SEM, ORG_COM).sessoes_com_resposta).toBe(0);
  });

  it("sabotagem: contar o intervalo inteiro (sem interseção) reproduziria o corrido e a fixture o distingue", () => {
    const p = painel(GERENTE_COM, ORG_COM);
    expect(p.tme_expediente_medio_segundos).not.toBe(p.tme_medio_segundos);
  });
});
