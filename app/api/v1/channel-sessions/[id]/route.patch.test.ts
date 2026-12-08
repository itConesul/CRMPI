/**
 * PATCH /api/v1/channel-sessions/[id] — departamento do número (spec 263, PR2 / #135).
 *
 * O dublê grava o `update` e aplica os filtros, para provar que a rota filtra por organização (um canal de outra
 * organização é 404 e não escreve) e que a FK composta recusada vira 422, não 500.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { createAdminClient } from "@/lib/supabase/admin";

import { PATCH } from "./route";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ loadAuthUser: vi.fn(), resolveActiveOrg: vi.fn(), mfaEmDivida: vi.fn(async () => false) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));

const ORG = "22222222-2222-4222-8222-222222222222";
const OUTRA = "33333333-3333-4333-8333-333333333333";
const USER = "11111111-1111-4111-8111-111111111111";
const CANAL = "44444444-4444-4444-8444-444444444444";
const SETOR = "55555555-5555-4555-8555-555555555555";

type Linha = Record<string, unknown>;

function banco(opts: { linhas?: Linha[]; erroNoUpdate?: { code: string; message: string }; funis?: Linha[]; etapas?: Linha[]; erroNoSelect?: boolean } = {}) {
  const tabelas: Record<string, Linha[]> = {
    channel_sessions: opts.linhas ?? [{ id: CANAL, organization_id: ORG, department_id: null, entry_pipeline_id: null, entry_stage_id: null, archived_at: null }],
    crm_pipelines: opts.funis ?? [],
    crm_stages: opts.etapas ?? [],
  };
  const linhas = tabelas.channel_sessions!;
  const escritas: Array<{ patch: Linha; filtros: Array<[string, unknown]> }> = [];
  const q = (tabela: string, patch: Linha | null) => {
    const filtros: Array<[string, unknown]> = [];
    const api = {
      select: () => api,
      eq: (c: string, v: unknown) => (filtros.push([c, v]), api),
      is: (c: string, v: unknown) => (filtros.push([c, v]), api),
      maybeSingle: async () => {
        if (patch) {
          escritas.push({ patch, filtros: [...filtros] });
          if (opts.erroNoUpdate) return { data: null, error: opts.erroNoUpdate };
        }
        if (!patch && opts.erroNoSelect) return { data: null, error: { code: "XX000", message: "banco fora" } };
        const achada = (tabelas[tabela] ?? []).find((l) => filtros.every(([c, v]) => (l[c] ?? null) === v));
        if (achada && patch) Object.assign(achada, patch);
        return { data: achada ? { ...achada } : null, error: null };
      },
    };
    return api;
  };
  vi.mocked(createAdminClient).mockReturnValue({ from: (t: string) => ({ select: () => q(t, null), update: (p: Linha) => q(t, p) }) } as never);
  return { escritas, linhas };
}

const req = (corpo: unknown, id = CANAL) =>
  new NextRequest(`http://localhost/api/v1/channel-sessions/${id}`, {
    method: "PATCH",
    body: JSON.stringify(corpo),
    headers: { "content-type": "application/json" },
  });
const ctx = (id = CANAL) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: USER },
    org: { orgId: ORG, name: "Org", role: "admin" },
  } as never);
});

describe("PATCH /api/v1/channel-sessions/[id]", () => {
  it("exige admin", async () => {
    const negado = new Response("{}", { status: 403 });
    vi.mocked(requireRole).mockResolvedValue({ ok: false, response: negado } as never);
    const db = banco();
    const r = await PATCH(req({ department_id: SETOR }), ctx());
    expect(r.status).toBe(403);
    expect(db.escritas).toHaveLength(0);
    expect(vi.mocked(requireRole).mock.calls[0]![0]).toBe("admin");
  });

  it("liga o número ao setor, filtra por organização e audita antes/depois", async () => {
    const db = banco();
    const r = await PATCH(req({ department_id: SETOR }), ctx());
    expect(r.status).toBe(200);
    expect(db.escritas).toHaveLength(1);
    expect(db.escritas[0]!.patch).toEqual({ department_id: SETOR });
    expect(db.escritas[0]!.filtros).toContainEqual(["organization_id", ORG]);
    expect(vi.mocked(audit)).toHaveBeenCalledWith(
      expect.objectContaining({ action: "channel.department_updated", resourceId: CANAL, metadata: { before: null, after: SETOR } }),
    );
  });

  it("null desliga o número do setor", async () => {
    const db = banco({ linhas: [{ id: CANAL, organization_id: ORG, department_id: SETOR, archived_at: null }] });
    const r = await PATCH(req({ department_id: null }), ctx());
    expect(r.status).toBe(200);
    expect(db.escritas[0]!.patch).toEqual({ department_id: null });
    expect(vi.mocked(audit)).toHaveBeenCalledWith(expect.objectContaining({ metadata: { before: SETOR, after: null } }));
  });

  it("falha de banco ao ler o canal → 500, não 404 'não encontrado'", async () => {
    const db = banco({ erroNoSelect: true });
    const r = await PATCH(req({ department_id: SETOR }), ctx());
    expect(r.status).toBe(500);
    expect(db.escritas).toHaveLength(0);
  });

  it("canal de OUTRA organização → 404 e nenhuma escrita", async () => {
    const db = banco({ linhas: [{ id: CANAL, organization_id: OUTRA, department_id: null, archived_at: null }] });
    const r = await PATCH(req({ department_id: SETOR }), ctx());
    expect(r.status).toBe(404);
    expect(db.escritas).toHaveLength(0);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });

  it("corpo inválido, campo extra ou id que não é uuid → 422 sem escrever", async () => {
    const db = banco();
    expect((await PATCH(req({ department_id: "não-é-uuid" }), ctx())).status).toBe(422);
    expect((await PATCH(req({}), ctx())).status).toBe(422);
    expect((await PATCH(req({ department_id: SETOR, status: "WORKING" }), ctx())).status).toBe(422);
    expect((await PATCH(req({ department_id: SETOR }), ctx("x"))).status).toBe(422);
    expect(db.escritas).toHaveLength(0);
  });

  it("a FK composta recusou (setor de outra organização ou inexistente) → 422, não 500", async () => {
    banco({ erroNoUpdate: { code: "23503", message: "channel_sessions_department_fk" } });
    const r = await PATCH(req({ department_id: SETOR }), ctx());
    expect(r.status).toBe(422);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/v1/channel-sessions/[id] — funil de entrada (spec 263, PR6)", () => {
  const FUNIL = "66666666-6666-4666-8666-666666666666";
  const OUTRO_SETOR = "77777777-7777-4777-8777-777777777777";
  const ETAPA = "88888888-8888-4888-8888-888888888888";
  const comSetor = (over: Linha = {}) => ({ id: CANAL, organization_id: ORG, department_id: SETOR, entry_pipeline_id: null, entry_stage_id: null, archived_at: null, ...over });
  const funil = (over: Linha = {}) => ({ id: FUNIL, organization_id: ORG, department_id: SETOR, is_archived: false, ...over });

  it("grava o funil de entrada do setor do número e audita antes/depois", async () => {
    const db = banco({ linhas: [comSetor()], funis: [funil()] });
    const r = await PATCH(req({ entry_pipeline_id: FUNIL }), ctx());
    expect(r.status).toBe(200);
    expect(db.escritas[0]!.patch).toMatchObject({ entry_pipeline_id: FUNIL });
    expect(vi.mocked(audit)).toHaveBeenCalledWith(
      expect.objectContaining({ action: "channel.entry_funnel_updated", metadata: { before: { pipeline_id: null, stage_id: null }, after: { pipeline_id: FUNIL, stage_id: null } } }),
    );
  });

  it("funil de OUTRO departamento → 422 e nenhuma escrita (a FK também recusaria)", async () => {
    const db = banco({ linhas: [comSetor()], funis: [funil({ department_id: OUTRO_SETOR })] });
    expect((await PATCH(req({ entry_pipeline_id: FUNIL }), ctx())).status).toBe(422);
    expect(db.escritas).toHaveLength(0);
  });

  it("número SEM departamento não aceita funil de entrada", async () => {
    const db = banco({ linhas: [comSetor({ department_id: null })], funis: [funil()] });
    expect((await PATCH(req({ entry_pipeline_id: FUNIL }), ctx())).status).toBe(422);
    expect(db.escritas).toHaveLength(0);
  });

  it("funil arquivado ou de outra organização → 422", async () => {
    banco({ linhas: [comSetor()], funis: [funil({ is_archived: true })] });
    expect((await PATCH(req({ entry_pipeline_id: FUNIL }), ctx())).status).toBe(422);
    banco({ linhas: [comSetor()], funis: [funil({ organization_id: OUTRA })] });
    expect((await PATCH(req({ entry_pipeline_id: FUNIL }), ctx())).status).toBe(422);
  });

  it("etapa que não é do funil (ou fechada) → 422; etapa aberta do funil → 200", async () => {
    banco({ linhas: [comSetor()], funis: [funil()], etapas: [{ id: ETAPA, organization_id: ORG, pipeline_id: "outro", is_archived: false, is_won: false, is_lost: false }] });
    expect((await PATCH(req({ entry_pipeline_id: FUNIL, entry_stage_id: ETAPA }), ctx())).status).toBe(422);
    banco({ linhas: [comSetor()], funis: [funil()], etapas: [{ id: ETAPA, organization_id: ORG, pipeline_id: FUNIL, is_archived: false, is_won: true, is_lost: false }] });
    expect((await PATCH(req({ entry_pipeline_id: FUNIL, entry_stage_id: ETAPA }), ctx())).status).toBe(422);
    banco({ linhas: [comSetor()], funis: [funil()], etapas: [{ id: ETAPA, organization_id: ORG, pipeline_id: FUNIL, is_archived: false, is_won: false, is_lost: false }] });
    expect((await PATCH(req({ entry_pipeline_id: FUNIL, entry_stage_id: ETAPA }), ctx())).status).toBe(200);
  });

  it("tirar o funil de entrada limpa também a etapa", async () => {
    const db = banco({ linhas: [comSetor({ entry_pipeline_id: FUNIL, entry_stage_id: ETAPA })], funis: [funil()] });
    expect((await PATCH(req({ entry_pipeline_id: null }), ctx())).status).toBe(200);
    expect(db.escritas[0]!.patch).toEqual({ entry_pipeline_id: null, entry_stage_id: null });
  });
});
