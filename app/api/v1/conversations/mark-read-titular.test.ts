/**
 * RF-1 e RF-6 (#70): só o titular zera o contador de não lidas. CA-1, CA-2 e CA-7.
 * O predicado contra o banco real está em `tests/invariants/mark-read-so-do-titular.test.ts`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import type { Actor } from "@/lib/api/handlers/types";

import { markConversationReadHandler } from "./_handler";

const ORG = "org-1";
const CONV = "cv-1";
const TITULAR = "user-titular";
const GESTOR = "user-gestor";

type Linha = Record<string, unknown>;

function banco(linhas: Linha[]) {
  const from = () => {
    const filtros: Array<[string, unknown]> = [];
    let patch: Linha | null = null;
    const q = {
      update: (p: Linha) => ((patch = p), q),
      select: () => q,
      eq: (c: string, v: unknown) => (filtros.push([c, v]), q),
      maybeSingle: async () => {
        const achada = linhas.find((l) => filtros.every(([c, v]) => l[c] === v));
        if (achada && patch) Object.assign(achada, patch);
        return { data: achada ? { ...achada } : null, error: null };
      },
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const conversa = (titular: string | null): Linha => ({
  id: CONV,
  organization_id: ORG,
  assigned_to_user_id: titular,
  unread_count_for_assignee: 3,
});

const ler = (linhas: Linha[], actor: Actor, org = ORG) =>
  markConversationReadHandler(banco(linhas), { organization_id: org, actor, requestId: "r" }, CONV);

describe("markConversationReadHandler — só o titular zera", () => {
  it("CA-1: quem não é o titular recebe a conversa e o contador segue 3", async () => {
    const linhas = [conversa(TITULAR)];
    const r = await ler(linhas, { type: "user", id: GESTOR });
    expect(r.unread_count_for_assignee).toBe(3);
    expect(linhas[0]!.unread_count_for_assignee).toBe(3);
  });

  it("CA-2: o titular zera", async () => {
    const linhas = [conversa(TITULAR)];
    const r = await ler(linhas, { type: "user", id: TITULAR });
    expect(r.unread_count_for_assignee).toBe(0);
    expect(linhas[0]!.unread_count_for_assignee).toBe(0);
  });

  it("CA-7: conversa sem dono ninguém zera", async () => {
    const linhas = [conversa(null)];
    await ler(linhas, { type: "user", id: GESTOR });
    expect(linhas[0]!.unread_count_for_assignee).toBe(3);
  });

  it("ator que não é pessoa não escreve, mesmo com o id do titular", async () => {
    const linhas = [conversa(TITULAR)];
    await ler(linhas, { type: "ai_agent", id: TITULAR } as unknown as Actor);
    expect(linhas[0]!.unread_count_for_assignee).toBe(3);
  });

  it("conversa de outra organização continua sendo 404", async () => {
    await expect(ler([conversa(TITULAR)], { type: "user", id: TITULAR }, "org-2")).rejects.toMatchObject({
      status: 404,
    });
  });
});
