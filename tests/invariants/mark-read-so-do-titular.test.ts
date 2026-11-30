/**
 * #70 — o predicado que `markConversationReadHandler` emite, sob a RLS real (CA-1, CA-2, CA-7).
 *
 * Inclui o teste de CARACTERIZAÇÃO da limitação RNF-4: a regra vale para a rota, não para o dado.
 * Quando a #99 endurecer `conversations_agent_update`, ele fica vermelho de propósito.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { GOV_AGENT_A, GOV_MANAGER, GOV_ORG, GOV_SESSION, seedGov, sql, writeCountAs } from "./gov-helpers";

const CONTATO = "cccccccc-3070-4000-8000-000000000001";
const CONVERSA = "cccccccc-4070-4000-8000-000000000001";

const naoLidas = () =>
  Number(sql(`select unread_count_for_assignee from public.conversations where id = '${CONVERSA}';`));

/** O mesmo UPDATE que o handler faz: só casa a linha do próprio ator. */
const marcarComoLida = (ator: string) =>
  writeCountAs(
    ator,
    `update public.conversations set unread_count_for_assignee = 0
      where id = '${CONVERSA}' and organization_id = '${GOV_ORG}' and assigned_to_user_id = '${ator}'`,
  );

const semear = (titular: string | null) =>
  sql(`
    update public.conversations
       set assigned_to_user_id = ${titular ? `'${titular}'` : "null"},
           assignee_kind = ${titular ? "'user'" : "null"},
           unread_count_for_assignee = 3
     where id = '${CONVERSA}';
  `);

beforeAll(() => {
  seedGov();
  sql(`
    insert into public.contacts (id, organization_id, display_name)
      values ('${CONTATO}', '${GOV_ORG}', 'Contato do não lido')
      on conflict do nothing;
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status)
      values ('${CONVERSA}', '${GOV_ORG}', '${CONTATO}', '${GOV_SESSION}', 'open')
      on conflict do nothing;
  `);
});

beforeEach(() => semear(GOV_AGENT_A));

describe("não lidas são do titular", () => {
  it("CA-1: o gestor, que enxerga a conversa, não casa linha nenhuma", () => {
    expect(marcarComoLida(GOV_MANAGER)).toBe(0);
    expect(naoLidas()).toBe(3);
  });

  it("CA-2: o titular zera", () => {
    expect(marcarComoLida(GOV_AGENT_A)).toBe(1);
    expect(naoLidas()).toBe(0);
  });

  it("CA-7: sem titular ninguém zera", () => {
    semear(null);
    expect(marcarComoLida(GOV_AGENT_A)).toBe(0);
    expect(naoLidas()).toBe(3);
  });

  it("RNF-4 (limitação declarada): um UPDATE direto, sem o filtro do titular, ainda passa na RLS", () => {
    const afetadas = writeCountAs(
      GOV_MANAGER,
      `update public.conversations set unread_count_for_assignee = 0 where id = '${CONVERSA}'`,
    );
    expect(afetadas).toBe(1);
    expect(naoLidas()).toBe(0);
  });
});
