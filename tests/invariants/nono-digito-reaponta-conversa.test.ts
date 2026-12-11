import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * A UNIÃO DO NONO DÍGITO NÃO PERDE A CONVERSA DA ATIVIDADE NEM A DO AVISO (pendência da T3.3 da #67, antes da T4b).
 *
 * O bloco da migration 0198 funde o contato de 12 dígitos no de 13 e APAGA a conversa 1:1 "perdedora". Ele reaponta, uma a
 * uma, as tabelas que já tinham `conversation_id` quando foi escrito. As duas colunas que nasceram depois ficaram de fora:
 *
 *   - `crm_lead_activities.conversation_id` (migration 0245, T3.3)
 *   - `agent_inbox_items.conversation_id`   (migration 0250, T3.3b)
 *
 * As duas têm `on delete set null (conversation_id)`, então o `delete from conversations` as ANULAVA em silêncio. A linha
 * sobrevive, mas deixa de dizer de qual conversa veio, e a T4b decide quem vê a atividade e o aviso por essa coluna.
 *
 * Medido num Postgres pg15 real (2026-12-04): baseline instalada, par 12+13 semeado com uma atividade e um aviso na conversa do
 * contato de 12 dígitos, baseline reaplicada como o `update.sh` faz. Resultado: as duas colunas viraram NULL, com 0 erros.
 *
 * O bloco da 0198 vive no baseline ANTES de as duas colunas existirem. Por isso o conserto não pode citá-las direto: num
 * `install.sh` fresco (`ON_ERROR_STOP=1`) o bloco rodaria sem as colunas. Ele as reaponta só se existirem. Este teste prova:
 *
 *  1. o bloco reaponta a atividade e o aviso para a conversa do contato canônico (o de 13 dígitos);
 *  2. quem NÃO está num par continua com a própria conversa (nenhum palpite, nenhum "reapontar tudo");
 *  3. a 2ª aplicação do bloco não muda nada (é o que o `update.sh` faz em todo clone).
 *
 * A mensagem agendada (migration 0267, #71) entrou depois com `on delete cascade`: fora do reaponte, o `delete` a APAGAVA.
 */

const MARCADOR = "-- ---- nono dígito canônico (migration 0198) ----";
const BASELINE = join(process.cwd(), "supabase", "baseline.sql");

/** O bloco da migration no baseline: do marcador até o próximo bloco. */
function blocoDaMigration(): string {
  const texto = readFileSync(BASELINE, "utf8");
  const ini = texto.indexOf(MARCADOR);
  if (ini < 0) throw new Error(`o apêndice da migration 0198 não está no baseline.sql (marcador "${MARCADOR}" ausente)`);
  const prox = texto.indexOf("\n-- ---- ", ini + MARCADOR.length);
  return texto.slice(ini, prox < 0 ? undefined : prox);
}

const u = (n: number): string => `19800000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const ORG = u(1);
const CANAL = u(2);
const PIPELINE = u(3);
const ESTAGIO = u(4);
const LEAD = u(5);

// O par: o MESMO número, com e sem o nono dígito.
const C12 = u(10);
const C13 = u(11);
const CONV_12 = u(20); // a conversa "perdedora": é apagada pela fusão
const CONV_13 = u(21); // a conversa do contato canônico: sobrevive
// Um terceiro contato, sem par.
const C_SOZINHO = u(12);
const CONV_SOZINHO = u(22);

const ATIV_NO_PAR = u(30);
const ATIV_SOZINHA = u(31);
const AVISO_NO_PAR = u(40);
const AVISO_SOZINHO = u(41);
const AGENDADA_NO_PAR = u(50);

function semear(): void {
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name) values ('${ORG}', 'org-nono-reaponta', 'Nono Reaponta LTDA', 'Nono Reaponta');
    insert into public.channel_sessions (id, organization_id, webhook_secret_encrypted, waha_session_name)
      values ('${CANAL}', '${ORG}', decode('00', 'hex'), 'nono-reaponta');
    insert into public.contacts (id, organization_id, phone_number) values
      ('${C12}', '${ORG}', '+551187654321'),
      ('${C13}', '${ORG}', '+5511987654321'),
      ('${C_SOZINHO}', '${ORG}', '+5521988887777');
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, is_group) values
      ('${CONV_12}', '${ORG}', '${C12}', '${CANAL}', false),
      ('${CONV_13}', '${ORG}', '${C13}', '${CANAL}', false),
      ('${CONV_SOZINHO}', '${ORG}', '${C_SOZINHO}', '${CANAL}', false);
    insert into public.crm_pipelines (id, organization_id, name, slug) values ('${PIPELINE}', '${ORG}', 'Pipeline', 'pipeline-nono');
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values ('${ESTAGIO}', '${ORG}', '${PIPELINE}', 'Etapa', 'etapa-nono', 1);
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title) values ('${LEAD}', '${ORG}', '${PIPELINE}', '${ESTAGIO}', 'Lead');
    insert into public.crm_lead_activities (id, organization_id, lead_id, source_module, type, conversation_id) values
      ('${ATIV_NO_PAR}', '${ORG}', '${LEAD}', 'ai', 'note', '${CONV_12}'),
      ('${ATIV_SOZINHA}', '${ORG}', '${LEAD}', 'ai', 'note', '${CONV_SOZINHO}');
    insert into public.agent_inbox_items (id, organization_id, kind, title, conversation_id) values
      ('${AVISO_NO_PAR}', '${ORG}', 'message_send_stuck', 'aviso do par', '${CONV_12}'),
      ('${AVISO_SOZINHO}', '${ORG}', 'message_send_stuck', 'aviso sozinho', '${CONV_SOZINHO}');
    insert into public.scheduled_messages (id, organization_id, conversation_id, body, scheduled_for) values
      ('${AGENDADA_NO_PAR}', '${ORG}', '${CONV_12}', 'texto agendado', now() + interval '1 day');
  `);
}

const conversaDa = (tabela: "crm_lead_activities" | "agent_inbox_items", id: string): string => {
  return sql(`select coalesce(conversation_id::text, '(null)') from public.${tabela} where id = '${id}'`);
};

const snapshot = (): string =>
  sql(`select
    (select string_agg(id::text || '=' || coalesce(conversation_id::text, '-'), ',' order by id) from public.crm_lead_activities where organization_id = '${ORG}') || '|' ||
    (select string_agg(id::text || '=' || coalesce(conversation_id::text, '-'), ',' order by id) from public.agent_inbox_items where organization_id = '${ORG}') || '|' ||
    (select count(*) from public.conversations where organization_id = '${ORG}')`);

let uniu = false;
/** A fusão roda UMA vez sobre o cenário semeado; todo teste que lê o resultado passa por aqui. */
function uneOPar(): void {
  if (uniu) return;
  sql(blocoDaMigration());
  uniu = true;
}

beforeAll(() => {
  semear();
});

describe("a união do nono dígito (bloco da 0198) preserva a conversa da atividade e do aviso", () => {
  it("o cenário é o que o teste diz: o par existe, as duas colunas existem e apontam para a conversa que vai ser apagada", () => {
    expect(sql(`select count(*) from public.conversations where id = '${CONV_12}'`)).toBe("1");
    expect(conversaDa("crm_lead_activities", ATIV_NO_PAR)).toBe(CONV_12);
    expect(conversaDa("agent_inbox_items", AVISO_NO_PAR)).toBe(CONV_12);
  });

  it("a conversa do contato de 12 dígitos é fundida (apagada) e o contato aponta para o canônico", () => {
    uneOPar();
    expect(sql(`select count(*) from public.conversations where id = '${CONV_12}'`)).toBe("0");
    expect(sql(`select is_merged_into::text from public.contacts where id = '${C12}'`)).toBe(C13);
  });

  it("a ATIVIDADE passa a apontar para a conversa do contato canônico, não para null", () => {
    uneOPar();
    expect(conversaDa("crm_lead_activities", ATIV_NO_PAR)).toBe(CONV_13);
  });

  it("o AVISO da Central passa a apontar para a conversa do contato canônico, não para null", () => {
    uneOPar();
    expect(conversaDa("agent_inbox_items", AVISO_NO_PAR)).toBe(CONV_13);
  });

  it("a MENSAGEM AGENDADA sobrevive e passa para a conversa do contato canônico", () => {
    uneOPar();
    expect(
      sql(`select coalesce((select conversation_id::text from public.scheduled_messages where id = '${AGENDADA_NO_PAR}'), '(apagada)')`),
    ).toBe(CONV_13);
  });

  it("quem NÃO está num par continua com a própria conversa", () => {
    uneOPar();
    expect(conversaDa("crm_lead_activities", ATIV_SOZINHA)).toBe(CONV_SOZINHO);
    expect(conversaDa("agent_inbox_items", AVISO_SOZINHO)).toBe(CONV_SOZINHO);
  });

  it("a 2ª aplicação do bloco (o que o update.sh faz) não muda nenhuma linha", () => {
    uneOPar();
    const antes = snapshot();
    sql(blocoDaMigration());
    expect(snapshot()).toBe(antes);
  });
});
