/**
 * Quem recebe o push (spec #120): Fase A (membro ATIVO e papel) e Fase B (VISIBILIDADE da conversa).
 *
 * O banco de mentira FILTRA de verdade (`tests/helpers/banco-em-memoria.ts`): tirar o `revoked_at is null` do código muda
 * o resultado e reprova. Um dublê que devolve tudo o que recebeu deixaria o defeito passar.
 *
 * A decisão de visibilidade é a de `lib/visibilidade/` (T3.4), a mesma de `fn_can_view_conversation`. Os conjuntos esperados
 * abaixo são os da tabela do CA-1 da spec, para uma conversa COM dono em modo `own`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { criarBanco, type Linha } from "@/tests/helpers/banco-em-memoria";

import { assinantesAtivos, destinatariosDeMensagem, podeReceberMencao } from "./destinatarios";

const { warn, info } = vi.hoisted(() => ({ warn: vi.fn(), info: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn, info, error: vi.fn() } }));

const ORG = "org-1";
const OUTRA = "org-2";
const CONVERSA = "conversa-1";
const SETOR = "setor-comercial";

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

interface Cenario {
  modo?: string;
  setorLigado?: boolean;
  /** A conversa: dono e setor. `null` = a conversa não existe. */
  conversa?: { assigned_to_user_id: string | null; department_id: string | null } | null;
  vinculosDeSetor?: Linha[];
}

/**
 * Os cinco da spec: dono, outro agent, manager, viewer e um membro REVOGADO (mais um que nem é membro e um de outra org).
 * A conversa tem dono (`u-dono`) e, por padrão, o modo é `own`.
 */
function cinco(c: Cenario = {}) {
  const conversa = c.conversa === undefined ? { assigned_to_user_id: "u-dono", department_id: null } : c.conversa;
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
    organizations: [
      {
        id: ORG,
        settings: {
          visibility_mode: c.modo ?? "own",
          ...(c.setorLigado ? { department_isolation: { enabled: true } } : {}),
        },
      },
    ],
    conversations: conversa ? [{ id: CONVERSA, organization_id: ORG, ...conversa }] : [],
    department_members: c.vinculosDeSetor ?? [],
  });
}

beforeEach(() => {
  warn.mockClear();
  info.mockClear();
});

describe("assinantesAtivos (Fase A)", () => {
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
});

describe("destinatariosDeMensagem (Fase B: ativos E que veem a conversa)", () => {
  const quem = async (c: Cenario) =>
    (await destinatariosDeMensagem(cinco(c), { organizationId: ORG, conversationId: CONVERSA })).map((a) => a.userId).sort();

  it("setor desligado, conversa COM dono em `own`: dono, manager e viewer. O outro agent NÃO recebe", async () => {
    expect(await quem({})).toEqual(["u-dono", "u-manager", "u-viewer"]);
  });

  it("o `viewer` RECEBE: é o que a regra de hoje faz, e ninguém o 'conserta' sem decisão de produto (RF-6)", async () => {
    expect(await quem({})).toContain("u-viewer");
  });

  it("o membro revogado não recebe em nenhum modo", async () => {
    for (const modo of ["all", "own_and_unassigned", "own"]) {
      expect(await quem({ modo })).not.toContain("u-revogado");
    }
  });

  it("modo `all`: o outro agent passa a ver, então recebe", async () => {
    expect(await quem({ modo: "all" })).toEqual(["u-agent", "u-dono", "u-manager", "u-viewer"]);
  });

  it("modo `own_and_unassigned` com conversa COM dono: o outro agent não recebe", async () => {
    expect(await quem({ modo: "own_and_unassigned" })).toEqual(["u-dono", "u-manager", "u-viewer"]);
  });

  it("modo `own_and_unassigned` com conversa SEM dono: o outro agent recebe", async () => {
    const c = { modo: "own_and_unassigned", conversa: { assigned_to_user_id: null, department_id: null } };
    expect(await quem(c)).toEqual(["u-agent", "u-dono", "u-manager", "u-viewer"]);
  });

  it("modo `own` com conversa SEM dono: só manager e viewer (agent não vê; dono não há)", async () => {
    const c = { conversa: { assigned_to_user_id: null, department_id: null } };
    expect(await quem(c)).toEqual(["u-manager", "u-viewer"]);
  });

  it("setor LIGADO, conversa sem setor: o mesmo conjunto do setor desligado", async () => {
    expect(await quem({ setorLigado: true })).toEqual(["u-dono", "u-manager", "u-viewer"]);
  });

  it("setor LIGADO, conversa de um setor a que o viewer NÃO pertence: dono e manager (o viewer sai)", async () => {
    const c = { setorLigado: true, conversa: { assigned_to_user_id: "u-dono", department_id: SETOR } };
    expect(await quem(c)).toEqual(["u-dono", "u-manager"]);
  });

  it("setor LIGADO, conversa de um setor a que o viewer PERTENCE: o viewer volta", async () => {
    const c = {
      setorLigado: true,
      conversa: { assigned_to_user_id: "u-dono", department_id: SETOR },
      vinculosDeSetor: [{ organization_id: ORG, user_id: "u-viewer", department_id: SETOR }],
    };
    expect(await quem(c)).toEqual(["u-dono", "u-manager", "u-viewer"]);
  });

  it("o setor desligado IGNORA o setor da conversa", async () => {
    const c = { conversa: { assigned_to_user_id: "u-dono", department_id: SETOR } };
    expect(await quem(c)).toEqual(["u-dono", "u-manager", "u-viewer"]);
  });

  it("uma leitura da conversa, uma do contexto e uma dos vínculos, não uma por assinante (RNF-1)", async () => {
    const banco = cinco();
    await destinatariosDeMensagem(banco, { organizationId: ORG, conversationId: CONVERSA });
    const por = (t: string) => banco.operacoes.filter((o) => o.tabela === t).length;
    expect(por("conversations")).toBe(1);
    expect(por("organizations")).toBe(1);
    expect(por("user_organizations")).toBe(1);
    expect(por("push_subscriptions")).toBe(1);
    expect(por("department_members")).toBe(1);
  });

  it("a conversa é lida com a ORGANIZAÇÃO no filtro", async () => {
    const banco = cinco();
    await destinatariosDeMensagem(banco, { organizationId: ORG, conversationId: CONVERSA });
    const lida = banco.operacoes.find((o) => o.tabela === "conversations")!;
    expect(lida.filtros).toEqual(
      expect.arrayContaining([
        { tipo: "eq", coluna: "organization_id", valor: ORG },
        { tipo: "eq", coluna: "id", valor: CONVERSA },
      ]),
    );
  });
});

describe("destinatariosDeMensagem: falha fechada (CA-5)", () => {
  const rodar = (banco: ReturnType<typeof cinco>) =>
    destinatariosDeMensagem(banco, { organizationId: ORG, conversationId: CONVERSA });

  it("conversa inexistente: zero, com o motivo no log", async () => {
    expect(await rodar(cinco({ conversa: null }))).toEqual([]);
    expect(warn).toHaveBeenCalledWith("push_destinatarios_indisponiveis", expect.objectContaining({ motivo: "conversa_inexistente" }));
  });

  it.each(["push_subscriptions", "user_organizations", "conversations", "organizations", "department_members"])(
    "erro ao ler %s: zero, com o motivo no log, só com ids e contagens",
    async (tabela) => {
      const banco = cinco();
      banco.erros[tabela] = "banco fora do ar com TEXTO-DA-MENSAGEM";
      expect(await rodar(banco)).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
      const [evento, ctx] = warn.mock.calls[0]!;
      expect(evento).toBe("push_destinatarios_indisponiveis");
      expect(ctx).toMatchObject({ organizationId: ORG, motivo: expect.any(String) });
      // O log traz o motivo, nunca o que o banco devolveu nem texto de mensagem.
      expect(JSON.stringify(warn.mock.calls)).not.toContain("TEXTO-DA-MENSAGEM");
    },
  );

  it("o `info` de uma decisão normal traz só contagens", async () => {
    await rodar(cinco());
    const [, ctx] = info.mock.calls.find((c) => c[0] === "push_destinatarios")!;
    expect(ctx).toMatchObject({ organizationId: ORG, assinantes: 4, visiveis: 3 });
  });
});

describe("podeReceberMencao (Fase B: ativo, agent+ E vê a conversa)", () => {
  const pode = (banco: ReturnType<typeof cinco>, toUserId: string, conversationId: string | null = CONVERSA) =>
    podeReceberMencao(banco, { organizationId: ORG, conversationId, toUserId });

  it("o dono e o manager recebem", async () => {
    expect(await pode(cinco(), "u-dono")).toBe(true);
    expect(await pode(cinco(), "u-manager")).toBe(true);
  });

  it("um `agent` que NÃO vê a conversa não recebe o trecho da nota (CA-2)", async () => {
    expect(await pode(cinco(), "u-agent")).toBe(false);
  });

  it("o mesmo `agent`, se vê a conversa, recebe", async () => {
    expect(await pode(cinco({ modo: "all" }), "u-agent")).toBe(true);
  });

  it("viewer não lê notas, ainda que veja a conversa", async () => {
    expect(await pode(cinco(), "u-viewer")).toBe(false);
  });

  it("membro revogado e quem não é membro não recebem", async () => {
    expect(await pode(cinco(), "u-revogado")).toBe(false);
    expect(await pode(cinco(), "u-fantasma")).toBe(false);
  });

  it("o papel de OUTRA organização não vale", async () => {
    const banco = cinco();
    banco.tabelas.user_organizations = [membro("u-x", "admin", false, OUTRA)];
    expect(await pode(banco, "u-x")).toBe(false);
  });

  it("sem conversa citada, fecha (Q-4)", async () => {
    expect(await pode(cinco(), "u-dono", null)).toBe(false);
  });

  it("conversa inexistente fecha e registra o motivo", async () => {
    expect(await pode(cinco({ conversa: null }), "u-dono")).toBe(false);
    expect(warn).toHaveBeenCalledWith("push_destinatarios_indisponiveis", expect.objectContaining({ motivo: "conversa_inexistente" }));
  });

  it.each(["user_organizations", "conversations", "organizations", "department_members"])(
    "erro ao ler %s fecha e registra o motivo",
    async (tabela) => {
      const banco = cinco();
      banco.erros[tabela] = "fora do ar";
      expect(await pode(banco, "u-dono")).toBe(false);
      expect(warn).toHaveBeenCalledWith("push_destinatarios_indisponiveis", expect.objectContaining({ motivo: expect.any(String) }));
    },
  );
});
