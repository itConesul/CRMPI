/**
 * Os compromissos por ID no MCP respeitam o alcance do token (#67, T3.6, T4): `crm_reschedule_appointment`,
 * `crm_cancel_appointment`, `crm_confirm_appointment` e `crm_set_appointment_outcome`. A visibilidade do compromisso é a da
 * CONVERSA dele; compromisso criado à mão, sem conversa, é visível (Q-5). O handler compartilhado com o REST é simulado.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as ConsultaDaAgenda from "@/lib/agenda/consulta";
import type { AtorDeVisibilidade } from "@/lib/visibilidade/regra";

const ORG = "22222222-2222-4222-8222-222222222222";
const SETOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SETOR_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const AG_A = "a9000000-0000-4000-8000-00000000000a";
const AG_B = "a9000000-0000-4000-8000-00000000000b";
const AG_MANUAL = "a9000000-0000-4000-8000-00000000000c";
const AG_CONVERSA_SUMIDA = "a9000000-0000-4000-8000-00000000000d";

const alterarAgendamentoHandler = vi.fn(async (..._a: unknown[]) => ({ id: "x" }));
const marcarAgendamentoHandler = vi.fn(async (..._a: unknown[]) => ({ id: "novo", meeting_state: null }));
const cancelarAgendamentoHandler = vi.fn(async (..._a: unknown[]) => ({ id: "x" }));
const listaAgendamentos = vi.fn(async (..._a: unknown[]) => ({ ok: true as const, agendamentos: [] }));
vi.mock("@/lib/agenda/consulta", async (original) => ({
  ...(await original<typeof ConsultaDaAgenda>()),
  listaAgendamentos: (...a: unknown[]) => listaAgendamentos(...a),
  idDoTipoPorSlug: async () => ({ id: "tipo-1", nome: "Consulta" }),
}));
vi.mock("@/app/api/v1/agenda/agendamentos/_handler", () => ({
  alterarAgendamentoHandler: (...a: unknown[]) => alterarAgendamentoHandler(...a),
  cancelarAgendamentoHandler: (...a: unknown[]) => cancelarAgendamentoHandler(...a),
  marcarAgendamentoHandler: (...a: unknown[]) => marcarAgendamentoHandler(...a),
}));

const LINHAS: Record<string, Record<string, unknown>> = {
  [AG_A]: { id: AG_A, conversation_id: "k-a", conversations: { assigned_to_user_id: null, department_id: SETOR_A } },
  [AG_B]: { id: AG_B, conversation_id: "k-b", conversations: { assigned_to_user_id: null, department_id: SETOR_B } },
  [AG_MANUAL]: { id: AG_MANUAL, conversation_id: null, conversations: null },
  [AG_CONVERSA_SUMIDA]: { id: AG_CONVERSA_SUMIDA, conversation_id: "k-x", conversations: null },
};
let isolamentoLigado = true;
let falhaNaOrganizacao = false;
let linhasLidas = 0;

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
      if (tabela === "calendar_appointments") {
        return {
          select: () => ({
            eq: () => ({
              eq: (_c: string, id: string) => ({
                maybeSingle: async () => {
                  linhasLidas += 1;
                  return { data: LINHAS[id] ?? null, error: null };
                },
              }),
            }),
          }),
        };
      }
      throw new Error(`tabela inesperada: ${tabela}`);
    },
  };
}

const ctxCom = (visibilidade: AtorDeVisibilidade, actor: Record<string, unknown> = { type: "ai_agent", id: "run-1", agent_id: "a1" }) =>
  ({
    organizationId: ORG,
    role: "ai_operator",
    actor,
    apiTokenId: "33333333-3333-4333-8333-333333333333",
    requestId: "44444444-4444-4444-8444-444444444444",
    visibilidade,
    supabase: supabaseFalso(),
  }) as never;

const restrito = (setores: string[]): AtorDeVisibilidade => ({ tipo: "token", tokenId: "t1", organizationId: ORG, alcance: { setores } });
const empresaInteira: AtorDeVisibilidade = { tipo: "token", tokenId: "t1", organizationId: ORG, alcance: "organizacao" };
const nativo: AtorDeVisibilidade = { tipo: "sistema", motivo: "runtime nativo em processo" };

beforeEach(() => {
  marcarAgendamentoHandler.mockClear();
  listaAgendamentos.mockClear();
  alterarAgendamentoHandler.mockClear();
  cancelarAgendamentoHandler.mockClear();
  isolamentoLigado = true;
  falhaNaOrganizacao = false;
  linhasLidas = 0;
});

type Chamada = (id: string, ctx: never) => Promise<Record<string, unknown>>;
async function ferramentas(): Promise<Array<{ nome: string; chave: string; chama: Chamada; handler: ReturnType<typeof vi.fn> }>> {
  const m = await import("./agendamento");
  const user = { type: "user", id: "u1" };
  return [
    { nome: "crm_reschedule_appointment", chave: "remarcado", handler: alterarAgendamentoHandler, chama: (id, ctx) => m.crmRescheduleAppointment.handler({ appointment_id: id, new_starts_at: "2026-12-10T12:00:00Z" }, ctx) as never },
    { nome: "crm_cancel_appointment", chave: "cancelado", handler: cancelarAgendamentoHandler, chama: (id, ctx) => m.crmCancelAppointment.handler({ appointment_id: id, reason: "o cliente avisou" }, ctx) as never },
    { nome: "crm_confirm_appointment", chave: "confirmado", handler: alterarAgendamentoHandler, chama: (id, ctx) => m.crmConfirmAppointment.handler({ appointment_id: id }, ctx) as never },
    { nome: "crm_set_appointment_outcome", chave: "registrado", handler: alterarAgendamentoHandler, chama: (id, ctx) => m.crmSetAppointmentOutcome.handler({ appointment_id: id, outcome: "completed" }, ctx) as never },
  ].map((f) => ({ ...f, user }) as never);
}

describe("compromissos por id: o alcance", () => {
  it("compromisso da conversa do setor do token, e o criado à mão (sem conversa): o handler roda (Q-5)", async () => {
    for (const f of await ferramentas()) {
      for (const id of [AG_A, AG_MANUAL]) {
        f.handler.mockClear();
        // `set_outcome` só chama o handler para ator humano; as outras, para qualquer um.
        const ator = f.nome === "crm_set_appointment_outcome" ? { type: "user", id: "u1" } : undefined;
        await f.chama(id, ctxCom(restrito([SETOR_A]), ator));
        expect(f.handler, `${f.nome} ${id}`).toHaveBeenCalledTimes(1);
      }
    }
  });

  it("compromisso de conversa de OUTRO setor: o MESMO `not_found` do inexistente, e o handler NÃO roda (RF-4, RF-5)", async () => {
    for (const f of await ferramentas()) {
      f.handler.mockClear();
      const ctx = ctxCom(restrito([SETOR_A]));
      const fora = await f.chama(AG_B, ctx);
      const inexistente = await f.chama("a9000000-0000-4000-8000-0000000000ff", ctx);
      expect(fora[f.chave], f.nome).toBe(false);
      expect(fora.motivo, f.nome).toBe("not_found");
      expect(fora, `${f.nome}: fora do alcance deve ser idêntico ao inexistente`).toEqual(inexistente);
      expect(f.handler, f.nome).not.toHaveBeenCalled();
    }
  });

  it("`set_outcome` com ator de IA não ecoa o href de um compromisso que o token não alcança (a recusa de ator vem DEPOIS da guarda)", async () => {
    const m = await import("./agendamento");
    const r = (await m.crmSetAppointmentOutcome.handler({ appointment_id: AG_B, outcome: "no_show" }, ctxCom(restrito([SETOR_A])))) as Record<string, unknown>;
    expect(r.motivo).toBe("not_found");
    expect(JSON.stringify(r)).not.toContain(AG_B);
  });

  it("conversa do compromisso sumida: não é do token (não vira \"pode ver\")", async () => {
    for (const f of await ferramentas()) {
      const r = await f.chama(AG_CONVERSA_SUMIDA, ctxCom(restrito([SETOR_A])));
      expect(r.motivo, f.nome).toBe("not_found");
    }
  });

  it("isolamento desligado, empresa inteira e runtime nativo: sem leitura extra, o handler roda como hoje", async () => {
    const f = (await ferramentas())[1]!;
    isolamentoLigado = false;
    await f.chama(AG_B, ctxCom(restrito([SETOR_A])));
    linhasLidas = 0;
    for (const ator of [empresaInteira, nativo]) await f.chama(AG_B, ctxCom(ator));
    expect(linhasLidas).toBe(0);
    expect(f.handler).toHaveBeenCalledTimes(3);
  });

  it("FALHA FECHADA: organização ilegível recusa (a exceção SOBE; não vira recusa de negócio nem libera)", async () => {
    falhaNaOrganizacao = true;
    for (const f of await ferramentas()) {
      f.handler.mockClear();
      await expect(f.chama(AG_A, ctxCom(restrito([SETOR_A])))).rejects.toThrow();
      expect(f.handler, f.nome).not.toHaveBeenCalled();
    }
  });
});

describe("crm_list_appointments: o alcance", () => {
  const filtroDe = () => (listaAgendamentos.mock.calls.at(-1)![2] as { filtroDeAlcance: string | null }).filtroDeAlcance;

  it("token restrito: o filtro do alcance vai para a CONSULTA de listaAgendamentos", async () => {
    const m = await import("./agendamento");
    await m.crmListAppointments.handler({ contact_id: "c0000000-0000-4000-8000-000000000001" } as never, ctxCom(restrito([SETOR_A])));
    expect(filtroDe()).toBe(`department_id.is.null,department_id.in.(${SETOR_A})`);
  });

  it("lista de setores vazia: só as conversas sem setor (e as sem conversa, que a consulta mantém), nunca a agenda inteira", async () => {
    const m = await import("./agendamento");
    await m.crmListAppointments.handler({ contact_id: "c0000000-0000-4000-8000-000000000001" } as never, ctxCom(restrito([])));
    expect(filtroDe()).toBe("department_id.is.null");
  });

  it("isolamento desligado, empresa inteira e runtime nativo: sem filtro (a consulta é a de hoje)", async () => {
    const m = await import("./agendamento");
    isolamentoLigado = false;
    await m.crmListAppointments.handler({ contact_id: "c0000000-0000-4000-8000-000000000001" } as never, ctxCom(restrito([SETOR_A])));
    await m.crmListAppointments.handler({ contact_id: "c0000000-0000-4000-8000-000000000001" } as never, ctxCom(empresaInteira));
    await m.crmListAppointments.handler({ contact_id: "c0000000-0000-4000-8000-000000000001" } as never, ctxCom(nativo));
    expect(listaAgendamentos.mock.calls.map((c) => (c[2] as { filtroDeAlcance: string | null }).filtroDeAlcance)).toEqual([null, null, null]);
  });

  it("FALHA FECHADA: organização ilegível recusa, e a consulta nem roda", async () => {
    const m = await import("./agendamento");
    falhaNaOrganizacao = true;
    await expect(
      m.crmListAppointments.handler({ contact_id: "c0000000-0000-4000-8000-000000000001" } as never, ctxCom(restrito([SETOR_A]))),
    ).rejects.toThrow();
    expect(listaAgendamentos).not.toHaveBeenCalled();
  });
});

describe("crm_book_appointment: não escolhe a conversa (grupo C do inventário, #229)", () => {
  const marcar = async (ctx: never) => {
    const m = await import("./agendamento");
    return m.crmBookAppointment.handler(
      { event_type_slug: "consulta", starts_at: "2026-12-10T12:00:00-03:00", contact_id: "c0000000-0000-4000-8000-000000000001" },
      ctx,
    );
  };

  it("NUNCA passa `conversation_id` ao handler: o compromisso de um token HTTP nasce SEM conversa, então não pode ser amarrado a uma de outro setor", async () => {
    for (const ator of [restrito([SETOR_A]), restrito([]), empresaInteira]) {
      marcarAgendamentoHandler.mockClear();
      await marcar(ctxCom(ator));
      const [, ctxDoHandler, entrada] = marcarAgendamentoHandler.mock.calls[0] as [unknown, Record<string, unknown>, Record<string, unknown>];
      expect(entrada).not.toHaveProperty("conversation_id");
      // E o único caminho que traz uma conversa (a fronteira do runtime, para o Google Meet) NÃO existe para o cliente MCP.
      expect(ctxDoHandler.meetingBooking).toBeUndefined();
    }
  });

  it("não lê conversa nem a organização para marcar: não há o que guardar (Q-5: sem conversa vale como sem setor)", async () => {
    await marcar(ctxCom(restrito([SETOR_A])));
    expect(linhasLidas).toBe(0);
    expect(marcarAgendamentoHandler).toHaveBeenCalledTimes(1);
  });
});
