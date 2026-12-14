/**
 * Participantes do negócio (spec negocio-como-centro, T2b): CA-11 (1 audit e 1 evento por vínculo e por remoção),
 * alcance (a service role não enxerga por RLS, então a sessão confere), a principal fora, e nenhum dado de identidade
 * em audit, evento ou erro.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { audit } from "@/lib/audit";
import type { ApiError } from "@/lib/api/types";
import { adicionarParticipante, removerParticipante, type ContextoDeParticipante } from "@/lib/leads/participantes";

vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));

const ORG = "0270dddd-0000-4000-8000-000000000001";
const ATOR = "0270dddd-1111-4000-8000-000000000001";
const NEG = "0270dddd-6666-4000-8000-000000000001";
const PRINCIPAL = "0270dddd-3333-4000-8000-000000000001";
const OUTRA = "0270dddd-3333-4000-8000-000000000002";
const LINHA = "0270dddd-7777-4000-8000-000000000001";
const ctx: ContextoDeParticipante = { organizationId: ORG, actorUserId: ATOR, requestId: "r1" };

/** Sessão que enxerga só o que `visiveis` lista, por tabela. */
function sessao(visiveis: Record<string, Array<Record<string, unknown>>>) {
  const from = (tabela: string) => {
    const filtros: Record<string, unknown> = {};
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (c: string, v: unknown) => ((filtros[c] = v), q),
      maybeSingle: () => {
        const achou = (visiveis[tabela] ?? []).find((l) => Object.entries(filtros).every(([c, v]) => c === "organization_id" || l[c] === v));
        return Promise.resolve({ data: achou ?? null, error: null });
      },
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

function admin(opts: { insert?: { data?: unknown; error?: { code?: string; message?: string } }; apagarErro?: boolean } = {}) {
  const eventos: Array<Record<string, unknown>> = [];
  const client = {
    from: () => ({
      insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: opts.insert?.data ?? null, error: opts.insert?.error ?? null }) }) }),
      delete: () => ({ eq: () => ({ eq: () => Promise.resolve({ error: opts.apagarErro ? { message: "x" } : null }) }) }),
    }),
    rpc: (_n: string, args: Record<string, unknown>) => {
      eventos.push(args);
      return Promise.resolve({ error: null });
    },
  } as unknown as SupabaseClient;
  return { client, eventos };
}

const NEGOCIO_VISIVEL = { crm_leads: [{ id: NEG, contact_id: PRINCIPAL }], contacts: [{ id: OUTRA }] };
const LINHA_OK = { data: { id: LINHA, lead_id: NEG, contact_id: OUTRA, role: "Sócio" } };

beforeEach(() => vi.mocked(audit).mockClear());

async function falha(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("esperava uma falha");
}

describe("adicionarParticipante", () => {
  it("CA-11: vincula e gera exatamente 1 audit e 1 evento, só com ids", async () => {
    const a = admin({ insert: LINHA_OK });
    const r = await adicionarParticipante(sessao(NEGOCIO_VISIVEL), a.client, ctx, NEG, { contact_id: OUTRA, role: "Sócio" });
    expect(r.id).toBe(LINHA);
    expect(audit).toHaveBeenCalledTimes(1);
    expect(vi.mocked(audit).mock.calls[0]![0]).toMatchObject({ action: "lead.participant_added", organizationId: ORG, resourceId: NEG });
    expect(a.eventos).toHaveLength(1);
    expect(a.eventos[0]).toMatchObject({ p_event_type: "lead.participant_added", p_organization_id: ORG });
    // Papel é texto livre do usuário: fica no banco, não em audit nem em evento.
    expect(JSON.stringify([vi.mocked(audit).mock.calls, a.eventos])).not.toContain("Sócio");
  });

  it("negócio que o usuário não vê é 404, e nada é gravado", async () => {
    const a = admin({ insert: LINHA_OK });
    const e = await falha(adicionarParticipante(sessao({ contacts: [{ id: OUTRA }] }), a.client, ctx, NEG, { contact_id: OUTRA }));
    expect(e.status).toBe(404);
    expect(audit).not.toHaveBeenCalled();
  });

  it("pessoa fora do alcance é 404 (a service role não enxerga por RLS)", async () => {
    const a = admin({ insert: LINHA_OK });
    const e = await falha(adicionarParticipante(sessao({ crm_leads: NEGOCIO_VISIVEL.crm_leads }), a.client, ctx, NEG, { contact_id: OUTRA }));
    expect(e.status).toBe(404);
    expect(audit).not.toHaveBeenCalled();
  });

  it("a pessoa principal do negócio não entra como participante", async () => {
    const a = admin({ insert: LINHA_OK });
    const e = await falha(adicionarParticipante(sessao({ ...NEGOCIO_VISIVEL, contacts: [{ id: PRINCIPAL }] }), a.client, ctx, NEG, { contact_id: PRINCIPAL }));
    expect(e.status).toBe(422);
    expect(audit).not.toHaveBeenCalled();
  });

  it("a mesma pessoa duas vezes é 409, sem repetir o DETAIL do banco", async () => {
    const a = admin({ insert: { error: { code: "23505", message: `Key (lead_id, contact_id)=(${NEG}, ${OUTRA}) already exists` } } });
    const e = await falha(adicionarParticipante(sessao(NEGOCIO_VISIVEL), a.client, ctx, NEG, { contact_id: OUTRA }));
    expect(e.status).toBe(409);
    expect(JSON.stringify({ c: e.code, m: e.message })).not.toContain(OUTRA);
    expect(audit).not.toHaveBeenCalled();
  });
});

describe("removerParticipante", () => {
  const VISIVEL = { ...NEGOCIO_VISIVEL, crm_lead_participants: [{ id: LINHA, lead_id: NEG, contact_id: OUTRA }] };

  it("CA-11: remove e gera exatamente 1 audit e 1 evento", async () => {
    const a = admin();
    expect(await removerParticipante(sessao(VISIVEL), a.client, ctx, NEG, OUTRA)).toEqual({ removed: true });
    expect(audit).toHaveBeenCalledTimes(1);
    expect(vi.mocked(audit).mock.calls[0]![0]).toMatchObject({ action: "lead.participant_removed", resourceId: NEG });
    expect(a.eventos).toHaveLength(1);
    expect(a.eventos[0]).toMatchObject({ p_event_type: "lead.participant_removed" });
  });

  it("participante que o usuário não vê é 404, e nada é apagado nem auditado", async () => {
    const a = admin();
    const e = await falha(removerParticipante(sessao(NEGOCIO_VISIVEL), a.client, ctx, NEG, OUTRA));
    expect(e.status).toBe(404);
    expect(audit).not.toHaveBeenCalled();
    expect(a.eventos).toHaveLength(0);
  });
});
