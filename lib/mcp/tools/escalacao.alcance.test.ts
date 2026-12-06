/**
 * `crm_resume_ai_attendance` respeita o alcance do token (#67, T3.6, T3): conversa de outro setor responde como inexistente
 * e o atendimento NÃO é devolvido ao agente. O caso de uso é simulado; o que se prova é a guarda e a ordem.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AtorDeVisibilidade } from "@/lib/visibilidade/regra";

const ORG = "22222222-2222-4222-8222-222222222222";
const SETOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SETOR_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CONV_A = "c0000000-0000-4000-8000-00000000000a";
const CONV_B = "c0000000-0000-4000-8000-00000000000b";

const devolver = vi.fn(async (..._a: unknown[]) => ({
  ok: true as const,
  conversationId: CONV_A,
  jaEstavaComOAgente: false,
  continuidade: { houveAtendimentoHumano: false, resumo: "", pendenciaComOCliente: null, decisoes: [], notas: [] },
}));
vi.mock("@/lib/escalacao/retomada", () => ({ devolverAtendimentoAoAgente: (...a: unknown[]) => devolver(...a) }));

const LINHAS: Record<string, { id: string; assigned_to_user_id: string | null; department_id: string | null }> = {
  [CONV_A]: { id: CONV_A, assigned_to_user_id: null, department_id: SETOR_A },
  [CONV_B]: { id: CONV_B, assigned_to_user_id: null, department_id: SETOR_B },
};
let isolamentoLigado = true;
let falhaNaOrganizacao = false;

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
      return {
        select: () => ({ eq: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: LINHAS[id] ?? null, error: null }) }) }) }),
      };
    },
  };
}

const ctxCom = (visibilidade: AtorDeVisibilidade, actor: Record<string, unknown> = { type: "user", id: "u1" }) =>
  ({
    organizationId: ORG,
    role: "agent",
    actor,
    apiTokenId: "33333333-3333-4333-8333-333333333333",
    requestId: "44444444-4444-4444-8444-444444444444",
    visibilidade,
    supabase: supabaseFalso(),
  }) as never;

const restrito = (setores: string[]): AtorDeVisibilidade => ({ tipo: "token", tokenId: "t1", organizationId: ORG, alcance: { setores } });
const nativo: AtorDeVisibilidade = { tipo: "sistema", motivo: "runtime nativo em processo" };

beforeEach(() => {
  devolver.mockClear();
  isolamentoLigado = true;
  falhaNaOrganizacao = false;
});

describe("crm_resume_ai_attendance", () => {
  it("conversa do alcance: devolve o atendimento ao agente", async () => {
    const { crmResumeAiAttendance } = await import("./escalacao");
    await expect(crmResumeAiAttendance.handler({ conversation_id: CONV_A }, ctxCom(restrito([SETOR_A])))).resolves.toMatchObject({ resumed: true });
    expect(devolver).toHaveBeenCalledTimes(1);
  });

  it("conversa de OUTRO setor: `conversation_not_found` e NADA é devolvido (RF-4, RF-5)", async () => {
    const { crmResumeAiAttendance } = await import("./escalacao");
    await expect(crmResumeAiAttendance.handler({ conversation_id: CONV_B }, ctxCom(restrito([SETOR_A])))).rejects.toThrow("conversation_not_found");
    expect(devolver).not.toHaveBeenCalled();
  });

  it("o erro de fora do alcance é IDÊNTICO ao da conversa inexistente", async () => {
    const { crmResumeAiAttendance } = await import("./escalacao");
    const ctx = ctxCom(restrito([SETOR_A]));
    const fora = await crmResumeAiAttendance.handler({ conversation_id: CONV_B }, ctx).catch((e) => (e as Error).message);
    const inexistente = await crmResumeAiAttendance
      .handler({ conversation_id: "c0000000-0000-4000-8000-0000000000ff" }, ctx)
      .catch((e) => (e as Error).message);
    expect(fora).toBe(inexistente);
  });

  it("a regra \"só uma pessoa devolve\" vem ANTES da guarda: um agente de IA recebe `resume_requires_person`, e não descobre nada da conversa", async () => {
    const { crmResumeAiAttendance } = await import("./escalacao");
    const ia = { type: "ai_agent", id: "run-1", agent_id: "agent-1" };
    await expect(crmResumeAiAttendance.handler({ conversation_id: CONV_B }, ctxCom(restrito([SETOR_A]), ia))).rejects.toThrow(
      /^resume_requires_person/,
    );
  });

  it("isolamento desligado e runtime nativo: devolve como hoje, em qualquer setor", async () => {
    const { crmResumeAiAttendance } = await import("./escalacao");
    isolamentoLigado = false;
    await crmResumeAiAttendance.handler({ conversation_id: CONV_B }, ctxCom(restrito([SETOR_A])));
    await crmResumeAiAttendance.handler({ conversation_id: CONV_B }, ctxCom(nativo));
    expect(devolver).toHaveBeenCalledTimes(2);
  });

  it("FALHA FECHADA: organização ilegível recusa a devolução (RF-8)", async () => {
    const { crmResumeAiAttendance } = await import("./escalacao");
    falhaNaOrganizacao = true;
    await expect(crmResumeAiAttendance.handler({ conversation_id: CONV_A }, ctxCom(restrito([SETOR_A])))).rejects.toThrow();
    expect(devolver).not.toHaveBeenCalled();
  });
});
