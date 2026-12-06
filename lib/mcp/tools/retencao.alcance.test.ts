/**
 * Os RETORNOS no MCP respeitam o alcance do token (#67, T3.6, T4): `crm_list_followups`, `crm_cancel_followup` e
 * `crm_schedule_followup`. Os casos de uso e as duas guardas são simulados; o que se prova é a FIAÇÃO: o que a ferramenta
 * passa, a ordem (guarda antes do efeito) e que a recusa por alcance é IDÊNTICA à resposta do alvo que não existe.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AtorDeVisibilidade } from "@/lib/visibilidade/regra";

const ORG = "22222222-2222-4222-8222-222222222222";
const SETOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CONTATO = "c0000000-0000-4000-8000-000000000001";
const LEAD = "d0000000-0000-4000-8000-000000000001";
const RETORNO = "e0000000-0000-4000-8000-000000000001";

const agendaRetornoNoCrm = vi.fn(async (..._a: unknown[]): Promise<Record<string, unknown>> => ({ ok: false, codigo: "cliente_nao_encontrado" }));
const cancelaRetornoNoCrm = vi.fn(async (..._a: unknown[]): Promise<Record<string, unknown>> => ({ ok: false, codigo: "nao_encontrado" }));
const listaRetornosNoCrm = vi.fn(async (..._a: unknown[]) => ({ ok: true as const, alvo: { leadId: null, contactId: CONTATO }, retornos: [] }));
const resolveAlvoDoRetorno = vi.fn(async (..._a: unknown[]): Promise<Record<string, unknown>> => ({ ok: true, alvo: { contactId: CONTATO, leadId: null } }));
const retornoNoAlcance = vi.fn(async (..._a: unknown[]) => true);
const atendimentoDoContatoNoAlcance = vi.fn(async (..._a: unknown[]) => true);
const audit = vi.fn(async (..._a: unknown[]) => undefined);
const carregaRadarDeRisco = vi.fn(async (..._a: unknown[]) => ({ items: [], counts: {}, total: 0, sem_proximo_passo: [], total_sem_proximo_passo: 0 }));
vi.mock("@/lib/leads/radar-de-risco", () => ({ carregaRadarDeRisco: (...a: unknown[]) => carregaRadarDeRisco(...a) }));

vi.mock("@/lib/followup/retorno-crm", () => ({
  agendaRetornoNoCrm: (...a: unknown[]) => agendaRetornoNoCrm(...a),
  cancelaRetornoNoCrm: (...a: unknown[]) => cancelaRetornoNoCrm(...a),
  listaRetornosNoCrm: (...a: unknown[]) => listaRetornosNoCrm(...a),
  resolveAlvoDoRetorno: (...a: unknown[]) => resolveAlvoDoRetorno(...a),
}));
vi.mock("../alcance-dos-retornos", () => ({
  retornoNoAlcance: (...a: unknown[]) => retornoNoAlcance(...a),
  atendimentoDoContatoNoAlcance: (...a: unknown[]) => atendimentoDoContatoNoAlcance(...a),
}));
vi.mock("@/lib/audit", () => ({ audit: (...a: unknown[]) => audit(...a) }));

let isolamentoLigado = true;
let falhaNaOrganizacao = false;

function supabaseFalso() {
  return {
    from(tabela: string) {
      if (tabela !== "organizations") throw new Error(`tabela inesperada: ${tabela}`);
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
    },
  };
}

const ctxCom = (visibilidade: AtorDeVisibilidade) =>
  ({
    organizationId: ORG,
    role: "ai_operator",
    actor: { type: "ai_agent", id: "run-1", agent_id: "a1" },
    apiTokenId: "33333333-3333-4333-8333-333333333333",
    requestId: "44444444-4444-4444-8444-444444444444",
    visibilidade,
    supabase: supabaseFalso(),
  }) as never;

const restrito = (setores: string[]): AtorDeVisibilidade => ({ tipo: "token", tokenId: "t1", organizationId: ORG, alcance: { setores } });
const empresaInteira: AtorDeVisibilidade = { tipo: "token", tokenId: "t1", organizationId: ORG, alcance: "organizacao" };
const nativo: AtorDeVisibilidade = { tipo: "sistema", motivo: "runtime nativo em processo" };

beforeEach(() => {
  for (const f of [carregaRadarDeRisco, agendaRetornoNoCrm, cancelaRetornoNoCrm, listaRetornosNoCrm, resolveAlvoDoRetorno, retornoNoAlcance, atendimentoDoContatoNoAlcance, audit]) f.mockClear();
  retornoNoAlcance.mockResolvedValue(true);
  atendimentoDoContatoNoAlcance.mockResolvedValue(true);
  isolamentoLigado = true;
  falhaNaOrganizacao = false;
});

describe("crm_list_followups", () => {
  const filtroDe = () => (listaRetornosNoCrm.mock.calls.at(-1)![2] as { filtroDeAlcance: string | null }).filtroDeAlcance;

  it("token restrito: o filtro do alcance vai para a lista; lista vazia de setores: só sem setor", async () => {
    const { crmListFollowups } = await import("./retencao");
    await crmListFollowups.handler({ contact_id: CONTATO, limit: 20 }, ctxCom(restrito([SETOR_A])));
    expect(filtroDe()).toBe(`department_id.is.null,department_id.in.(${SETOR_A})`);
    await crmListFollowups.handler({ contact_id: CONTATO, limit: 20 }, ctxCom(restrito([])));
    expect(filtroDe()).toBe("department_id.is.null");
  });

  it("isolamento desligado, empresa inteira e runtime nativo: sem filtro", async () => {
    const { crmListFollowups } = await import("./retencao");
    isolamentoLigado = false;
    await crmListFollowups.handler({ contact_id: CONTATO, limit: 20 }, ctxCom(restrito([SETOR_A])));
    await crmListFollowups.handler({ contact_id: CONTATO, limit: 20 }, ctxCom(empresaInteira));
    await crmListFollowups.handler({ contact_id: CONTATO, limit: 20 }, ctxCom(nativo));
    expect(listaRetornosNoCrm.mock.calls.map((c) => (c[2] as { filtroDeAlcance: string | null }).filtroDeAlcance)).toEqual([null, null, null]);
  });

  it("FALHA FECHADA: organização ilegível recusa, e a lista nem é lida", async () => {
    const { crmListFollowups } = await import("./retencao");
    falhaNaOrganizacao = true;
    await expect(crmListFollowups.handler({ contact_id: CONTATO, limit: 20 }, ctxCom(restrito([SETOR_A])))).rejects.toThrow();
    expect(listaRetornosNoCrm).not.toHaveBeenCalled();
  });
});

describe("crm_cancel_followup", () => {
  it("retorno do alcance: cancela", async () => {
    const { crmCancelFollowup } = await import("./retencao");
    await crmCancelFollowup.handler({ followup_id: RETORNO, reason: "o cliente respondeu" }, ctxCom(restrito([SETOR_A])));
    expect(cancelaRetornoNoCrm).toHaveBeenCalledTimes(1);
  });

  it("retorno FORA do alcance: resposta IDÊNTICA à do retorno que não existe, e NADA é cancelado nem auditado", async () => {
    const { crmCancelFollowup } = await import("./retencao");
    const inexistente = await crmCancelFollowup.handler({ followup_id: RETORNO, reason: "x" }, ctxCom(restrito([SETOR_A])));
    cancelaRetornoNoCrm.mockClear();
    retornoNoAlcance.mockResolvedValue(false);
    const fora = await crmCancelFollowup.handler({ followup_id: RETORNO, reason: "x" }, ctxCom(restrito([SETOR_A])));
    expect(fora).toEqual(inexistente);
    expect(fora).toMatchObject({ cancelado: false, motivo: "nao_encontrado" });
    expect(cancelaRetornoNoCrm).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("FALHA FECHADA: se a guarda não pôde decidir, a exceção sobe e nada é cancelado", async () => {
    const { crmCancelFollowup } = await import("./retencao");
    retornoNoAlcance.mockRejectedValueOnce(new Error("leitura falhou"));
    await expect(crmCancelFollowup.handler({ followup_id: RETORNO, reason: "x" }, ctxCom(restrito([SETOR_A])))).rejects.toThrow("leitura falhou");
    expect(cancelaRetornoNoCrm).not.toHaveBeenCalled();
  });
});

describe("crm_schedule_followup", () => {
  const entrada = { contact_id: CONTATO, in_hours: 24, reason: "voltar a falar", promise: "retornar" };

  it("a conversa que o atendimento escolheria está no alcance: agenda", async () => {
    const { crmScheduleFollowup } = await import("./retencao");
    await crmScheduleFollowup.handler(entrada, ctxCom(restrito([SETOR_A])));
    expect(agendaRetornoNoCrm).toHaveBeenCalledTimes(1);
  });

  it("conversa FORA do alcance: resposta IDÊNTICA à do cliente inexistente, e NADA é agendado (agendar GRAVA na conversa)", async () => {
    const { crmScheduleFollowup } = await import("./retencao");
    const inexistente = await crmScheduleFollowup.handler(entrada, ctxCom(nativo));
    agendaRetornoNoCrm.mockClear();
    atendimentoDoContatoNoAlcance.mockResolvedValue(false);
    const fora = await crmScheduleFollowup.handler(entrada, ctxCom(restrito([SETOR_A])));
    expect(fora).toEqual(inexistente);
    expect(fora).toMatchObject({ agendado: false, motivo: "cliente_nao_encontrado" });
    expect(agendaRetornoNoCrm).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("com `lead_id` a recusa é a do NEGÓCIO inexistente (o mesmo código que o fluxo normal daria)", async () => {
    const { crmScheduleFollowup } = await import("./retencao");
    atendimentoDoContatoNoAlcance.mockResolvedValue(false);
    const fora = await crmScheduleFollowup.handler({ ...entrada, contact_id: undefined, lead_id: LEAD }, ctxCom(restrito([SETOR_A])));
    expect(fora).toMatchObject({ agendado: false, motivo: "negocio_nao_encontrado" });
  });

  it("alvo que nem resolve: segue o fluxo normal (a recusa é a de sempre, sem guarda)", async () => {
    const { crmScheduleFollowup } = await import("./retencao");
    resolveAlvoDoRetorno.mockResolvedValueOnce({ ok: false, codigo: "cliente_nao_encontrado" });
    await crmScheduleFollowup.handler(entrada, ctxCom(restrito([SETOR_A])));
    expect(atendimentoDoContatoNoAlcance).not.toHaveBeenCalled();
    expect(agendaRetornoNoCrm).toHaveBeenCalledTimes(1);
  });

  it("isolamento desligado, empresa inteira e runtime nativo: NENHUMA leitura de guarda, agenda como hoje", async () => {
    const { crmScheduleFollowup } = await import("./retencao");
    isolamentoLigado = false;
    await crmScheduleFollowup.handler(entrada, ctxCom(restrito([SETOR_A])));
    for (const ator of [empresaInteira, nativo]) await crmScheduleFollowup.handler(entrada, ctxCom(ator));
    expect(resolveAlvoDoRetorno).not.toHaveBeenCalled();
    expect(atendimentoDoContatoNoAlcance).not.toHaveBeenCalled();
    expect(agendaRetornoNoCrm).toHaveBeenCalledTimes(3);
  });

  it("recusa por retorno vivo: só descreve o retorno existente a quem o alcança (#232, ponto 3)", async () => {
    const { crmScheduleFollowup } = await import("./retencao");
    agendaRetornoNoCrm.mockResolvedValue({
      ok: false,
      codigo: "ja_existe_retorno",
      janela: { minAheadMs: 1, maxAheadMs: 2 },
      existente: { id: RETORNO, quando: "2026-12-10T12:00:00Z", motivo: "reconfirmar a proposta" },
    });
    const visto = (await crmScheduleFollowup.handler(entrada, ctxCom(restrito([SETOR_A])))) as Record<string, unknown>;
    expect(visto.motivo).toBe("ja_existe_retorno");
    expect(visto.retorno_existente).toMatchObject({ id: RETORNO });

    retornoNoAlcance.mockResolvedValue(false);
    const escondido = (await crmScheduleFollowup.handler(entrada, ctxCom(restrito([SETOR_A])))) as Record<string, unknown>;
    expect(escondido.motivo).toBe("ja_existe_retorno");
    expect(escondido.retorno_existente).toBeUndefined();
    expect(JSON.stringify(escondido)).not.toContain(RETORNO);
  });
});

describe("crm_list_at_risk_leads", () => {
  const filtroDe = () => (carregaRadarDeRisco.mock.calls.at(-1)![1] as { filtroDeAlcance: string | null }).filtroDeAlcance;

  it("token restrito: o filtro do alcance vai para o radar; lista de setores vazia: só as conversas sem setor", async () => {
    const { crmListAtRiskLeads } = await import("./retencao");
    await crmListAtRiskLeads.handler({ limit: 50 }, ctxCom(restrito([SETOR_A])));
    expect(filtroDe()).toBe(`department_id.is.null,department_id.in.(${SETOR_A})`);
    await crmListAtRiskLeads.handler({ limit: 50 }, ctxCom(restrito([])));
    expect(filtroDe()).toBe("department_id.is.null");
  });

  it("isolamento desligado, empresa inteira e runtime nativo: sem filtro", async () => {
    const { crmListAtRiskLeads } = await import("./retencao");
    isolamentoLigado = false;
    await crmListAtRiskLeads.handler({ limit: 50 }, ctxCom(restrito([SETOR_A])));
    await crmListAtRiskLeads.handler({ limit: 50 }, ctxCom(empresaInteira));
    await crmListAtRiskLeads.handler({ limit: 50 }, ctxCom(nativo));
    expect(carregaRadarDeRisco.mock.calls.map((c) => (c[1] as { filtroDeAlcance: string | null }).filtroDeAlcance)).toEqual([null, null, null]);
  });

  it("FALHA FECHADA: organização ilegível recusa, e o radar nem é lido", async () => {
    const { crmListAtRiskLeads } = await import("./retencao");
    falhaNaOrganizacao = true;
    await expect(crmListAtRiskLeads.handler({ limit: 50 }, ctxCom(restrito([SETOR_A])))).rejects.toThrow();
    expect(carregaRadarDeRisco).not.toHaveBeenCalled();
  });
});
