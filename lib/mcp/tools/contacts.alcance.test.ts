/**
 * `crm_search_contacts` e `crm_get_contact` NÃO devolvem a prévia da última conversa (#67, T3.6, T4).
 *
 * O handler compartilhado com o REST anexa `conversa` (id, prévia da última mensagem, não lidas) a cada contato; o inventário da
 * T0 contou isso como vazamento do MCP. Lendo as ferramentas, elas montam a resposta CAMPO A CAMPO e nenhuma devolve `conversa`:
 * não há prévia a filtrar. Este teste FIXA isso: se uma das duas passar a repassar a conversa, ela voltaria a mostrar a prévia
 * de conversa de outro setor a um token restrito, e o teste reprova.
 */
import { describe, expect, it, vi } from "vitest";

const SEGREDO = "texto da conversa de OUTRO setor";
const CONVERSA = { id: "c0000000-0000-4000-8000-0000000000aa", preview: SEGREDO, last_message_at: "2026-12-04T10:00:00Z", unread: 3 };
const contato = {
  id: "k0000000-0000-4000-8000-000000000001",
  name: "Ana",
  display_name: "Ana Souza",
  email: "ana@exemplo.test",
  phone_number: "+5511999990000",
  tags: ["vip"],
  source: "manual",
  consent: {},
  is_blocked: false,
  is_anonymized: false,
  cpf_available: false,
  created_at: "2026-12-01T00:00:00Z",
  last_activity_at: "2026-12-04T10:00:00Z",
  conversa: CONVERSA,
};

vi.mock("@/app/api/v1/contacts/_handler", () => ({
  listContactsHandler: async () => ({ contacts: [contato], cursor: null, has_more: false }),
  getContactHandler: async () => contato,
}));

const ctx = {
  organizationId: "22222222-2222-4222-8222-222222222222",
  role: "agent",
  actor: { type: "ai_agent", id: "r1", agent_id: "a1" },
  apiTokenId: "t",
  requestId: "r",
  visibilidade: { tipo: "token", tokenId: "t1", organizationId: "22222222-2222-4222-8222-222222222222", alcance: { setores: [] } },
  supabase: {},
} as never;

describe("contatos no MCP: a prévia da conversa não sai", () => {
  it("`crm_search_contacts` devolve o contato, mas nem a conversa nem a prévia dela", async () => {
    const { crmSearchContacts } = await import("./contacts");
    const r = (await crmSearchContacts.handler({ query: "ana", limit: 10 }, ctx)) as { contacts: Array<Record<string, unknown>> };
    expect(r.contacts[0]).toMatchObject({ id: contato.id, name: "Ana Souza" });
    const texto = JSON.stringify(r);
    expect(texto).not.toContain(SEGREDO);
    expect(texto).not.toContain(CONVERSA.id);
    expect(r.contacts[0]).not.toHaveProperty("conversa");
  });

  it("`crm_get_contact` devolve o contato, mas nem a conversa nem a prévia dela", async () => {
    const { crmGetContact } = await import("./contacts");
    const r = (await crmGetContact.handler({ contact_id: contato.id }, ctx)) as Record<string, unknown>;
    expect(r).toMatchObject({ id: contato.id, display_name: "Ana Souza" });
    const texto = JSON.stringify(r);
    expect(texto).not.toContain(SEGREDO);
    expect(texto).not.toContain(CONVERSA.id);
    expect(r).not.toHaveProperty("conversa");
  });
});
