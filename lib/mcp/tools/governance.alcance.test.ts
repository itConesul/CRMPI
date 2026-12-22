/**
 * As ferramentas de GOVERNANÇA do MCP respeitam o alcance do token (#67, T3.6, T3): `crm_assign_conversation` (com a regra B),
 * `crm_manage_tags` (alvo conversa) e `crm_get_queue_status`. Sem banco: um cliente falso que responde por tabela.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Role } from "@/lib/auth/types";
import type { AtorDeVisibilidade } from "@/lib/visibilidade/regra";

const ORG = "22222222-2222-4222-8222-222222222222";
const SETOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SETOR_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CONV_A = "c0000000-0000-4000-8000-00000000000a";
const CONV_B = "c0000000-0000-4000-8000-00000000000b";
const CONV_SEM_SETOR = "c0000000-0000-4000-8000-00000000000c";
const DESTINO_DO_SETOR_A = "d0000000-0000-4000-8000-00000000000a";
const DESTINO_DE_OUTRO_SETOR = "d0000000-0000-4000-8000-00000000000b";
const DESTINO_SEM_SETOR = "d0000000-0000-4000-8000-00000000000c";
const DESTINO_GERENTE = "d0000000-0000-4000-8000-00000000000d";

const audit = vi.fn(async (..._a: unknown[]) => undefined);
vi.mock("@/lib/audit", () => ({ audit: (...a: unknown[]) => audit(...a) }));
const getQueueStatus = vi.fn(async (..._a: unknown[]) => ({ queue_size: 0, avg_wait_seconds: 0, online_eligible_count: 0 }));
vi.mock("@/lib/routing/queue", () => ({ getQueueStatus: (...a: unknown[]) => getQueueStatus(...a) }));

interface Linha {
  id: string;
  organization_id: string;
  assigned_to_user_id: string | null;
  department_id: string | null;
  tags: string[];
}
const CONVERSAS: Record<string, Linha> = {
  [CONV_A]: { id: CONV_A, organization_id: ORG, assigned_to_user_id: null, department_id: SETOR_A, tags: [] },
  [CONV_B]: { id: CONV_B, organization_id: ORG, assigned_to_user_id: null, department_id: SETOR_B, tags: [] },
  [CONV_SEM_SETOR]: { id: CONV_SEM_SETOR, organization_id: ORG, assigned_to_user_id: null, department_id: null, tags: [] },
};
const MEMBROS: Record<string, { role: Role; setores: string[] }> = {
  [DESTINO_DO_SETOR_A]: { role: "agent", setores: [SETOR_A] },
  [DESTINO_DE_OUTRO_SETOR]: { role: "agent", setores: [SETOR_B] },
  [DESTINO_SEM_SETOR]: { role: "agent", setores: [] },
  [DESTINO_GERENTE]: { role: "manager", setores: [] },
};

let isolamentoLigado = true;
let falhaNaOrganizacao = false;
let falhaNosSetoresDoDestino = false;
let rpcs: Array<{ nome: string; args: Record<string, unknown> }> = [];
let atualizacoes: Array<Record<string, unknown>> = [];
let leiturasDeConversa = 0;

function supabaseFalso() {
  return {
    from(tabela: string) {
      if (tabela === "organizations") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () =>
                falhaNaOrganizacao
                  ? { data: null, error: { message: "detalhe interno do banco" } }
                  : { data: { settings: { department_isolation: { enabled: isolamentoLigado } } }, error: null },
            }),
          }),
        };
      }
      if (tabela === "conversations") {
        return {
          select: () => ({
            eq: (_c: string, id: string) => ({
              eq: () => ({
                maybeSingle: async () => {
                  leiturasDeConversa += 1;
                  return { data: CONVERSAS[id] ?? null, error: null };
                },
              }),
            }),
          }),
          update: (v: Record<string, unknown>) => {
            atualizacoes.push(v);
            return { eq: () => ({ eq: async () => ({ error: null }) }) };
          },
        };
      }
      if (tabela === "user_organizations") {
        return {
          select: () => ({
            eq: () => ({
              in: (_c: string, ids: string[]) => ({
                is: async () => ({
                  data: ids.filter((i) => MEMBROS[i]).map((i) => ({ user_id: i, role: MEMBROS[i]!.role })),
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (tabela === "department_members") {
        return {
          select: () => ({
            eq: () => ({
              in: async (_c: string, ids: string[]) =>
                falhaNosSetoresDoDestino
                  ? { data: null, error: { message: "detalhe interno do banco" } }
                  : {
                      data: ids.flatMap((i) => (MEMBROS[i]?.setores ?? []).map((d) => ({ user_id: i, department_id: d }))),
                      error: null,
                    },
            }),
          }),
        };
      }
      if (tabela === "crm_pipelines") {
        // Migration 0286: com o isolamento ligado, o carregador lê os funis por departamento. Nenhum funil aqui.
        return { select: () => ({ eq: async () => ({ data: [], error: null }) }) };
      }
      if (tabela === "contacts") {
        return {
          select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "k1", tags: [] }, error: null }) }) }) }),
          update: (v: Record<string, unknown>) => {
            atualizacoes.push(v);
            return { eq: () => ({ eq: async () => ({ error: null }) }) };
          },
        };
      }
      throw new Error(`tabela inesperada: ${tabela}`);
    },
    rpc: async (nome: string, args: Record<string, unknown>) => {
      rpcs.push({ nome, args });
      return { data: [{ id: args.p_conversation_id }], error: null };
    },
  };
}

function ctxCom(visibilidade: AtorDeVisibilidade, role: Role = "agent") {
  return {
    organizationId: ORG,
    role,
    actor: { type: "ai_agent", id: "run-1", agent_id: "agent-1" },
    apiTokenId: "33333333-3333-4333-8333-333333333333",
    requestId: "44444444-4444-4444-8444-444444444444",
    visibilidade,
    supabase: supabaseFalso(),
  } as never;
}

const restrito = (setores: string[]): AtorDeVisibilidade => ({ tipo: "token", tokenId: "t1", organizationId: ORG, alcance: { setores } });
const empresaInteira: AtorDeVisibilidade = { tipo: "token", tokenId: "t1", organizationId: ORG, alcance: "organizacao" };
const nativo: AtorDeVisibilidade = { tipo: "sistema", motivo: "runtime nativo em processo" };

beforeEach(() => {
  audit.mockClear();
  getQueueStatus.mockClear();
  isolamentoLigado = true;
  falhaNaOrganizacao = false;
  falhaNosSetoresDoDestino = false;
  rpcs = [];
  atualizacoes = [];
  leiturasDeConversa = 0;
});

describe("crm_assign_conversation: o alcance", () => {
  const transferir = (conv: string, para: string | null = DESTINO_DO_SETOR_A) => ({
    conversation_id: conv,
    to_user_id: para,
    reason: para === null ? ("release" as const) : ("transfer" as const),
  });

  it("conversa do alcance: atribui", async () => {
    const { crmAssignConversation } = await import("./governance");
    const r = await crmAssignConversation.handler(transferir(CONV_A), ctxCom(restrito([SETOR_A])));
    expect(r).toMatchObject({ assigned: true });
    expect(rpcs).toHaveLength(1);
  });

  it("conversa de OUTRO setor: `conversation_not_found`, sem atribuir nem auditar (RF-4, RF-5)", async () => {
    const { crmAssignConversation } = await import("./governance");
    await expect(crmAssignConversation.handler(transferir(CONV_B), ctxCom(restrito([SETOR_A])))).rejects.toThrow("conversation_not_found");
    expect(rpcs).toHaveLength(0);
    expect(audit).not.toHaveBeenCalled();
  });

  it("o erro de fora do alcance é IDÊNTICO ao da conversa inexistente", async () => {
    const { crmAssignConversation } = await import("./governance");
    const ctx = ctxCom(restrito([SETOR_A]));
    const fora = await crmAssignConversation.handler(transferir(CONV_B), ctx).catch((e) => (e as Error).message);
    const inexistente = await crmAssignConversation
      .handler(transferir("c0000000-0000-4000-8000-0000000000ff"), ctx)
      .catch((e) => (e as Error).message);
    expect(fora).toBe(inexistente);
  });

  it("FALHA FECHADA: organização ilegível recusa antes de ler a conversa (RF-8)", async () => {
    const { crmAssignConversation } = await import("./governance");
    falhaNaOrganizacao = true;
    await expect(crmAssignConversation.handler(transferir(CONV_A), ctxCom(restrito([SETOR_A])))).rejects.toThrow();
    expect(leiturasDeConversa).toBe(0);
    expect(rpcs).toHaveLength(0);
  });
});

describe("crm_assign_conversation: a regra B (Q-4)", () => {
  const transferir = (conv: string, para: string | null) => ({
    conversation_id: conv,
    to_user_id: para,
    reason: para === null ? ("release" as const) : ("transfer" as const),
  });

  it("token `agent` não passa a conversa de um setor a quem é de OUTRO setor: forbidden_role, nada gravado", async () => {
    const { crmAssignConversation } = await import("./governance");
    await expect(
      crmAssignConversation.handler(transferir(CONV_A, DESTINO_DE_OUTRO_SETOR), ctxCom(restrito([SETOR_A]), "agent")),
    ).rejects.toThrow(/^forbidden_role/);
    expect(rpcs).toHaveLength(0);
    expect(audit).not.toHaveBeenCalled();
  });

  it("destino SEM departamento nenhum, com a conversa tendo setor, está fora do setor", async () => {
    const { crmAssignConversation } = await import("./governance");
    await expect(
      crmAssignConversation.handler(transferir(CONV_A, DESTINO_SEM_SETOR), ctxCom(restrito([SETOR_A]), "agent")),
    ).rejects.toThrow(/^forbidden_role/);
  });

  it("para quem é do MESMO setor, passa", async () => {
    const { crmAssignConversation } = await import("./governance");
    await expect(
      crmAssignConversation.handler(transferir(CONV_A, DESTINO_DO_SETOR_A), ctxCom(restrito([SETOR_A]), "agent")),
    ).resolves.toMatchObject({ assigned: true });
  });

  it("destino `manager` recebe de qualquer setor (decisão do dono, 2026-12-02)", async () => {
    const { crmAssignConversation } = await import("./governance");
    await expect(
      crmAssignConversation.handler(transferir(CONV_A, DESTINO_GERENTE), ctxCom(restrito([SETOR_A]), "agent")),
    ).resolves.toMatchObject({ assigned: true });
  });

  it("conversa SEM setor: não há \"fora do setor\", o `agent` transfere livremente", async () => {
    const { crmAssignConversation } = await import("./governance");
    await expect(
      crmAssignConversation.handler(transferir(CONV_SEM_SETOR, DESTINO_DE_OUTRO_SETOR), ctxCom(restrito([SETOR_A]), "agent")),
    ).resolves.toMatchObject({ assigned: true });
  });

  it("token `manager` transfere para qualquer um, em qualquer setor do SEU alcance", async () => {
    const { crmAssignConversation } = await import("./governance");
    await expect(
      crmAssignConversation.handler(transferir(CONV_A, DESTINO_DE_OUTRO_SETOR), ctxCom(restrito([SETOR_A]), "manager")),
    ).resolves.toMatchObject({ assigned: true });
  });

  it("com o isolamento DESLIGADO a regra B não vale (RF-6)", async () => {
    const { crmAssignConversation } = await import("./governance");
    isolamentoLigado = false;
    await expect(
      crmAssignConversation.handler(transferir(CONV_A, DESTINO_DE_OUTRO_SETOR), ctxCom(restrito([SETOR_A]), "agent")),
    ).resolves.toMatchObject({ assigned: true });
  });

  it("o token de EMPRESA INTEIRA com papel `agent` também segue a regra B (o papel decide o que ele pode fazer)", async () => {
    const { crmAssignConversation } = await import("./governance");
    await expect(
      crmAssignConversation.handler(transferir(CONV_A, DESTINO_DE_OUTRO_SETOR), ctxCom(empresaInteira, "agent")),
    ).rejects.toThrow(/^forbidden_role/);
  });

  it("liberar (to_user_id nulo) volta para a fila e não escolhe ninguém: a regra B não se aplica", async () => {
    const { crmAssignConversation } = await import("./governance");
    CONVERSAS[CONV_A]!.assigned_to_user_id = DESTINO_DE_OUTRO_SETOR;
    try {
      await expect(
        crmAssignConversation.handler(transferir(CONV_A, null), ctxCom(restrito([SETOR_A]), "agent")),
      ).resolves.toMatchObject({ assigned: true });
    } finally {
      CONVERSAS[CONV_A]!.assigned_to_user_id = null;
    }
  });

  it("o runtime nativo (`sistema`) não tem regra B: transfere como hoje (RF-7)", async () => {
    const { crmAssignConversation } = await import("./governance");
    await expect(
      crmAssignConversation.handler(transferir(CONV_A, DESTINO_DE_OUTRO_SETOR), ctxCom(nativo, "agent")),
    ).resolves.toMatchObject({ assigned: true });
  });

  it("FALHA FECHADA: se os setores do destino não puderam ser lidos, a transferência é recusada", async () => {
    const { crmAssignConversation } = await import("./governance");
    falhaNosSetoresDoDestino = true;
    await expect(
      crmAssignConversation.handler(transferir(CONV_A, DESTINO_DO_SETOR_A), ctxCom(restrito([SETOR_A]), "agent")),
    ).rejects.toThrow();
    expect(rpcs).toHaveLength(0);
  });
});

describe("crm_manage_tags: o alcance vale para o alvo CONVERSA", () => {
  const tag = (conv: string) => ({ target_kind: "conversation" as const, target_id: conv, add: ["vip"] });

  it("conversa do alcance: grava a tag e audita", async () => {
    const { crmManageTags } = await import("./governance");
    await expect(crmManageTags.handler(tag(CONV_A), ctxCom(restrito([SETOR_A])))).resolves.toMatchObject({ tags: ["vip"] });
    expect(atualizacoes).toEqual([{ tags: ["vip"] }]);
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it("conversa de OUTRO setor: `target_not_found`, SEM gravar e SEM auditar (RF-4, RF-5)", async () => {
    const { crmManageTags } = await import("./governance");
    await expect(crmManageTags.handler(tag(CONV_B), ctxCom(restrito([SETOR_A])))).rejects.toThrow("target_not_found");
    expect(atualizacoes).toEqual([]);
    expect(audit).not.toHaveBeenCalled();
  });

  it("o erro de fora do alcance é IDÊNTICO ao do alvo inexistente", async () => {
    const { crmManageTags } = await import("./governance");
    const ctx = ctxCom(restrito([SETOR_A]));
    const fora = await crmManageTags.handler(tag(CONV_B), ctx).catch((e) => (e as Error).message);
    const inexistente = await crmManageTags.handler(tag("c0000000-0000-4000-8000-0000000000ff"), ctx).catch((e) => (e as Error).message);
    expect(fora).toBe(inexistente);
  });

  it("o alvo CONTATO não passa pela guarda de conversa (dimensão do lead, sem setor): o token restrito grava, sem ler a organização", async () => {
    const { crmManageTags } = await import("./governance");
    falhaNaOrganizacao = true; // se a ferramenta lesse a organização para um contato, falharia aqui
    await expect(
      crmManageTags.handler({ target_kind: "contact", target_id: "k0000000-0000-4000-8000-000000000001", add: ["vip"] }, ctxCom(restrito([SETOR_A]))),
    ).resolves.toMatchObject({ tags: ["vip"] });
  });

  it("isolamento desligado e runtime nativo: grava como hoje, em qualquer setor", async () => {
    const { crmManageTags } = await import("./governance");
    isolamentoLigado = false;
    await crmManageTags.handler(tag(CONV_B), ctxCom(restrito([SETOR_A])));
    await crmManageTags.handler(tag(CONV_B), ctxCom(nativo));
    expect(atualizacoes).toHaveLength(2);
  });

  it("FALHA FECHADA: organização ilegível recusa antes de ler a conversa", async () => {
    const { crmManageTags } = await import("./governance");
    falhaNaOrganizacao = true;
    await expect(crmManageTags.handler(tag(CONV_A), ctxCom(restrito([SETOR_A])))).rejects.toThrow();
    expect(leiturasDeConversa).toBe(0);
    expect(atualizacoes).toEqual([]);
  });
});

describe("crm_get_queue_status: o alcance", () => {
  const FILTRO_A = `department_id.is.null,department_id.in.(${SETOR_A})`;

  it("token restrito: o filtro do alcance vai para a CONSULTA da fila, junto com a data", async () => {
    const { crmGetQueueStatus } = await import("./governance");
    await crmGetQueueStatus.handler({}, ctxCom(restrito([SETOR_A])));
    expect(getQueueStatus).toHaveBeenCalledTimes(1);
    expect(getQueueStatus.mock.calls[0]![3]).toBe(FILTRO_A);
  });

  it("lista de setores vazia: a fila é só a das conversas sem setor, nunca a organização inteira", async () => {
    const { crmGetQueueStatus } = await import("./governance");
    await crmGetQueueStatus.handler({}, ctxCom(restrito([])));
    expect(getQueueStatus.mock.calls[0]![3]).toBe("department_id.is.null");
  });

  it("isolamento desligado, empresa inteira e runtime nativo: sem filtro, como hoje", async () => {
    const { crmGetQueueStatus } = await import("./governance");
    isolamentoLigado = false;
    await crmGetQueueStatus.handler({}, ctxCom(restrito([SETOR_A])));
    await crmGetQueueStatus.handler({}, ctxCom(empresaInteira));
    await crmGetQueueStatus.handler({}, ctxCom(nativo));
    expect(getQueueStatus.mock.calls.map((c) => c[3])).toEqual([null, null, null]);
  });

  it("FALHA FECHADA: organização ilegível recusa, sem devolver a fila inteira", async () => {
    const { crmGetQueueStatus } = await import("./governance");
    falhaNaOrganizacao = true;
    await expect(crmGetQueueStatus.handler({}, ctxCom(restrito([SETOR_A])))).rejects.toThrow();
    expect(getQueueStatus).not.toHaveBeenCalled();
  });
});
