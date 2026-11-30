/**
 * RF-5 e RNF-3 (#70), CA-6: quando `manager`+ lê as mensagens da conversa de outro titular, o
 * SERVIDOR grava `conversation.spy_viewed`, uma vez por (org, conversa, ator) a cada 30 minutos.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Actor } from "@/lib/api/handlers/types";
import { AUDIT_ACTIONS } from "@/lib/audit/actions";

const audit = vi.fn(async (..._a: unknown[]) => undefined);
vi.mock("@/lib/audit", () => ({ audit: (...a: unknown[]) => audit(...a) }));

const reservas = new Set<string>();
let redisFora = false;
const ttls: number[] = [];
vi.mock("@/lib/messaging/envio-unico-armazem", () => ({
  armazemDeProducao: () => ({
    setNx: async (chave: string, _v: string, ttl: number) => {
      if (redisFora) throw new Error("redis_timeout");
      ttls.push(ttl);
      if (reservas.has(chave)) return false;
      reservas.add(chave);
      return true;
    },
  }),
}));

import { listMessagesHandler } from "./_handler";

const TITULAR = "user-titular";
const GESTOR = "user-gestor";
let titularDaConversa: string | null = TITULAR;

const db = {
  from: (tabela: string) => {
    const q = {
      select: () => q,
      eq: () => q,
      order: () => q,
      limit: () => q,
      or: () => q,
      maybeSingle: async () => ({ data: { assigned_to_user_id: titularDaConversa }, error: null }),
      then: (ok: (r: unknown) => unknown) =>
        Promise.resolve({ data: tabela === "messages" ? [] : null, error: null }).then(ok),
    };
    return q;
  },
} as unknown as SupabaseClient;

const ler = (actor: Actor) =>
  listMessagesHandler(db, { organization_id: "org-1", actor, requestId: "r" }, "cv-1", { limit: 50 });

const assentar = () => new Promise((r) => setTimeout(r, 10));

beforeEach(() => {
  audit.mockClear();
  reservas.clear();
  ttls.length = 0;
  redisFora = false;
  titularDaConversa = TITULAR;
});

describe("auditoria de leitura da conversa de outro", () => {
  it("CA-6: gestor grava uma linha, e a segunda leitura na janela não grava", async () => {
    await ler({ type: "user", id: GESTOR, role: "manager" });
    await assentar();
    await ler({ type: "user", id: GESTOR, role: "manager" });
    await assentar();
    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit.mock.calls[0]![0]).toMatchObject({
      action: "conversation.spy_viewed",
      actorUserId: GESTOR,
      organizationId: "org-1",
      resourceType: "conversation",
      resourceId: "cv-1",
      metadata: { assigned_to_user_id: TITULAR },
    });
    expect(ttls[0]).toBe(30 * 60);
  });

  it.each([
    ["o titular lendo a própria", { type: "user", id: TITULAR, role: "manager" }, TITULAR],
    ["conversa sem titular", { type: "user", id: GESTOR, role: "admin" }, null],
    ["agent lendo a de outro", { type: "user", id: GESTOR, role: "agent" }, TITULAR],
    ["agente de IA", { type: "ai_agent", id: GESTOR, role: "admin" }, TITULAR],
    ["ator sem papel informado", { type: "user", id: GESTOR }, TITULAR],
  ])("não grava: %s", async (_nome, actor, titular) => {
    titularDaConversa = titular;
    await ler(actor as unknown as Actor);
    await assentar();
    expect(audit).not.toHaveBeenCalled();
  });

  it("token de API entra como token, e não como pessoa", async () => {
    await ler({ type: "user", id: "tok-1", role: "admin", api_token_id: "tok-1" });
    await assentar();
    expect(audit.mock.calls[0]![0]).toMatchObject({ actorUserId: null, actorApiTokenId: "tok-1" });
  });

  it("Redis fora do ar: a leitura responde, audita, e a janela passa a valer na memória", async () => {
    redisFora = true;
    await expect(ler({ type: "user", id: GESTOR, role: "manager" })).resolves.toMatchObject({ messages: [] });
    await assentar();
    await ler({ type: "user", id: GESTOR, role: "manager" });
    await assentar();
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it("RNF-3: falha do audit não altera a resposta da leitura", async () => {
    audit.mockRejectedValueOnce(new Error("boom"));
    await expect(ler({ type: "user", id: GESTOR, role: "manager" })).resolves.toMatchObject({ messages: [] });
    await assentar();
  });

  it("a ação está no vocabulário, de onde o painel de auditoria deriva o filtro", () => {
    expect(AUDIT_ACTIONS).toContain("conversation.spy_viewed");
  });
});
