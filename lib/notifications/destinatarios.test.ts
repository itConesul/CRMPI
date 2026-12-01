/**
 * Quem recebe o push (spec #120, Fase A: membro ATIVO e papel).
 *
 * O banco de mentira FILTRA de verdade (`tests/helpers/banco-em-memoria.ts`): tirar o `revoked_at is null` do código muda
 * o resultado e reprova. Um dublê que devolve tudo o que recebeu deixaria o defeito passar.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { criarBanco } from "@/tests/helpers/banco-em-memoria";

import { assinantesAtivos, destinatariosDeMensagem, podeReceberMencao } from "./destinatarios";

const { warn } = vi.hoisted(() => ({ warn: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn, info: vi.fn(), error: vi.fn() } }));

const ORG = "org-1";
const OUTRA = "org-2";
const CONVERSA = "conversa-1";

const sub = (id: string, userId: string, org = ORG) => ({
  id,
  organization_id: org,
  user_id: userId,
  endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
  p256dh: "p",
  auth: "a",
});
const membro = (userId: string, role: string, revogado = false, org = ORG) => ({
  organization_id: org,
  user_id: userId,
  role,
  revoked_at: revogado ? "2026-11-01T00:00:00Z" : null,
});

/** Os cinco da spec: dono, outro agent, manager, viewer e um membro REVOGADO (mais um que nem é membro e um de outra org). */
function cinco() {
  return criarBanco({
    push_subscriptions: [
      sub("s-dono", "u-dono"),
      sub("s-agent", "u-agent"),
      sub("s-manager", "u-manager"),
      sub("s-viewer", "u-viewer"),
      sub("s-revogado", "u-revogado"),
      sub("s-fantasma", "u-fantasma"),
      sub("s-outra-org", "u-dono", OUTRA),
    ],
    user_organizations: [
      membro("u-dono", "agent"),
      membro("u-agent", "agent"),
      membro("u-manager", "manager"),
      membro("u-viewer", "viewer"),
      membro("u-revogado", "agent", true),
      membro("u-dono", "agent", false, OUTRA),
    ],
  });
}

beforeEach(() => warn.mockClear());

describe("assinantesAtivos", () => {
  it("devolve só assinante de membro ATIVO desta organização, com o papel", async () => {
    const r = await assinantesAtivos(cinco(), ORG);
    expect(r.map((x) => x.assinante.id).sort()).toEqual(["s-agent", "s-dono", "s-manager", "s-viewer"]);
    expect(Object.fromEntries(r.map((x) => [x.assinante.userId, x.papel]))).toEqual({
      "u-dono": "agent",
      "u-agent": "agent",
      "u-manager": "manager",
      "u-viewer": "viewer",
    });
  });

  it("o membro revogado e quem não é membro não aparecem, nem a inscrição de outra organização", async () => {
    const ids = (await assinantesAtivos(cinco(), ORG)).map((x) => x.assinante.id);
    expect(ids).not.toContain("s-revogado");
    expect(ids).not.toContain("s-fantasma");
    expect(ids).not.toContain("s-outra-org");
  });

  it("uma leitura da lista de membros para todos os assinantes, não uma por assinante (RNF-1)", async () => {
    const banco = cinco();
    await assinantesAtivos(banco, ORG);
    expect(banco.operacoes.filter((o) => o.tabela === "user_organizations")).toHaveLength(1);
    expect(banco.operacoes.filter((o) => o.tabela === "push_subscriptions")).toHaveLength(1);
  });
});

describe("destinatariosDeMensagem (Fase A: os ativos)", () => {
  it("devolve dono, outro agent, manager e viewer; o revogado fica de fora", async () => {
    const r = await destinatariosDeMensagem(cinco(), { organizationId: ORG, conversationId: CONVERSA });
    expect(r.map((a) => a.userId).sort()).toEqual(["u-agent", "u-dono", "u-manager", "u-viewer"]);
  });

  it("o `viewer` RECEBE: é o que a regra de hoje faz, e ninguém o 'conserta' sem decisão de produto (RF-6)", async () => {
    const r = await destinatariosDeMensagem(cinco(), { organizationId: ORG, conversationId: CONVERSA });
    expect(r.map((a) => a.userId)).toContain("u-viewer");
  });

  it.each(["push_subscriptions", "user_organizations"])(
    "falha fechada: erro ao ler %s devolve zero e registra o motivo, só com contagens",
    async (tabela) => {
      const banco = cinco();
      banco.erros[tabela] = "banco fora do ar";
      const r = await destinatariosDeMensagem(banco, { organizationId: ORG, conversationId: CONVERSA });
      expect(r).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
      const [evento, ctx] = warn.mock.calls[0]!;
      expect(evento).toBe("push_destinatarios_indisponiveis");
      expect(ctx).toMatchObject({ organizationId: ORG, motivo: expect.any(String) });
    },
  );
});

describe("podeReceberMencao", () => {
  const pode = (db: ReturnType<typeof cinco>, toUserId: string, conversationId: string | null = CONVERSA) =>
    podeReceberMencao(db, { organizationId: ORG, conversationId, toUserId });

  it("agent e manager ativos recebem", async () => {
    expect(await pode(cinco(), "u-agent")).toBe(true);
    expect(await pode(cinco(), "u-manager")).toBe(true);
  });

  it("viewer não lê notas, então não recebe o trecho de uma", async () => {
    expect(await pode(cinco(), "u-viewer")).toBe(false);
  });

  it("membro revogado e quem não é membro não recebem", async () => {
    expect(await pode(cinco(), "u-revogado")).toBe(false);
    expect(await pode(cinco(), "u-fantasma")).toBe(false);
  });

  it("o papel de OUTRA organização não vale: o usuário só é membro lá", async () => {
    const banco = criarBanco({ user_organizations: [membro("u-x", "admin", false, OUTRA)] });
    expect(await pode(banco as never, "u-x")).toBe(false);
  });

  it("sem conversa citada, fecha (Q-4): não há como conferir, e a caixa de entrada não é destino", async () => {
    expect(await pode(cinco(), "u-agent", null)).toBe(false);
  });

  it("erro ao ler os membros fecha e registra o motivo", async () => {
    const banco = cinco();
    banco.erros.user_organizations = "fora do ar";
    expect(await pode(banco, "u-agent")).toBe(false);
    expect(warn).toHaveBeenCalledWith("push_destinatarios_indisponiveis", expect.objectContaining({ motivo: expect.any(String) }));
  });
});
