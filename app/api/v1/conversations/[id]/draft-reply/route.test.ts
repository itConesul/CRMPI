/**
 * `GET /conversations/[id]/draft-reply` — a PROPRIEDADE que classifica a rota na varredura de visibilidade (#67, T3.5,
 * `sessao-primeiro`).
 *
 * A rota lê `ai_reply_drafts` por `pg` (que ignora a RLS), mas só DEPOIS de ler a conversa pela SESSÃO (com a RLS valendo) e de
 * responder 404 se ela a esconde; a consulta usa o id da linha PROVADA, não o da URL. É por isso que dispensa a função de
 * visibilidade. O teste mede o comportamento: conversa escondida é 404 e o `pg` NEM É CONSULTADO; com a linha provada, o `pg` entra
 * com o id dela.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "22222222-2222-4222-8222-222222222222";
const DA_URL = "77777777-7777-4777-8777-777777777777";
const PROVADA = "88888888-8888-4888-8888-888888888888";

let conversaDaSessao: Record<string, unknown> | null = null;
const consultasPg: Array<{ sql: string; params: unknown[] }> = [];
const tabelasDaSessao: string[] = [];

vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async () => ({ ok: true, user: { id: "u", idioma: "pt-BR" }, org: { orgId: ORG, role: "agent" } })),
}));
vi.mock("@/lib/agent-engine/agent/request-deps", () => ({ requestTurnDeps: vi.fn(() => ({})) }));
vi.mock("@/lib/ai/reply-draft", () => ({ generateReplyDraft: vi.fn() }));
vi.mock("@/lib/agent-engine/db/request-pool", () => ({
  getRequestPool: () => ({
    query: async (sql: string, params: unknown[]) => {
      consultasPg.push({ sql, params });
      return { rows: [] };
    },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (tabela: string) => {
      tabelasDaSessao.push(tabela);
      const cadeia: unknown = new Proxy(() => undefined, {
        get: (_t, k) => (k === "then" ? (ok: (v: unknown) => unknown) => ok({ data: conversaDaSessao, error: null }) : () => cadeia),
      });
      return cadeia;
    },
  }),
}));

import { GET } from "./route";

const chamar = () =>
  GET(new NextRequest(`http://localhost/api/v1/conversations/${DA_URL}/draft-reply`), { params: Promise.resolve({ id: DA_URL }) });

beforeEach(() => {
  conversaDaSessao = null;
  consultasPg.length = 0;
  tabelasDaSessao.length = 0;
});

describe("conversations/[id]/draft-reply GET — a sessão prova a conversa ANTES do pg", () => {
  it("a sessão não devolve a conversa (a RLS a esconde): 404 e o pg NEM É CONSULTADO", async () => {
    conversaDaSessao = null;
    const res = await chamar();

    expect(res?.status).toBe(404);
    expect(tabelasDaSessao).toEqual(["conversations"]);
    expect(consultasPg).toEqual([]);
  });

  it("a sessão devolve a conversa: o pg lê os rascunhos com o id da linha PROVADA, e só depois", async () => {
    conversaDaSessao = { id: PROVADA, contact_id: "c", channel_session_id: "s" };
    const res = await chamar();

    expect(res?.status).toBe(200);
    expect(tabelasDaSessao).toEqual(["conversations"]);
    expect(consultasPg).toHaveLength(1);
    expect(consultasPg[0]?.sql).toContain("from ai_reply_drafts");
    expect(consultasPg[0]?.params).toEqual([ORG, PROVADA]);
  });
});
