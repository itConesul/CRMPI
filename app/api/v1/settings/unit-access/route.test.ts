/**
 * `PATCH /api/v1/settings/unit-access` (spec 263, PR8): ligar exige o isolamento por departamento (Q-1) e nunca liga o outro em
 * silêncio; desligar é sempre permitido; mandar o valor que já vale não grava nem audita; o merge do jsonb é não destrutivo; só
 * `admin`. A prévia vem do servidor em modo leitura.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { createAdminClient } from "@/lib/supabase/admin";
import { lerEstruturaFaltante } from "@/lib/visibilidade/estrutura-ativacao";
import { pendenciasAbertas as pendenciasReais, PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO } from "@/lib/visibilidade/pendencias-ativacao";

import { GET, PATCH } from "./route";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
// A lista REAL é provada em `lib/visibilidade/pendencias-ativacao.test.ts` e no bloco "pendências de segurança" abaixo. Nos demais
// testes a lista é esvaziada para exercitar o fluxo que vale quando todas as pendências fecharem.
vi.mock("@/lib/visibilidade/pendencias-ativacao", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return { ...real, pendenciasAbertas: vi.fn(() => [] as string[]) };
});
// D-4: a leitura da estrutura é mockada; o padrão é a estrutura completa. O bloco "estrutura (D-4)" prova a trava.
vi.mock("@/lib/visibilidade/estrutura-ativacao", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/visibilidade/estrutura-ativacao")>();
  return { ...real, lerEstruturaFaltante: vi.fn(async () => ({ numeros_sem_departamento_ou_funil: [], departamentos_sem_unidade: [] })) };
});
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));

const ORG = "22222222-2222-4222-8222-222222222222";
const USER = "11111111-1111-4111-8111-111111111111";

function banco(settings: Record<string, unknown> | null) {
  const updates: unknown[] = [];
  const rpcs: string[] = [];
  const client = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { settings }, error: null }) }) }),
      update: (v: unknown) => ({ eq: async () => (updates.push(v), { error: null }) }),
    }),
    rpc: async (fn: string) => (rpcs.push(fn), { data: { operadores: 3 }, error: null }),
  };
  vi.mocked(createAdminClient).mockReturnValue(client as never);
  return { updates, rpcs };
}
const req = (corpo: unknown) =>
  new NextRequest("http://localhost/api/v1/settings/unit-access", { method: "PATCH", body: JSON.stringify(corpo), headers: { "content-type": "application/json" } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(pendenciasReais).mockReturnValue([]);
  vi.mocked(lerEstruturaFaltante).mockResolvedValue({ numeros_sem_departamento_ou_funil: [], departamentos_sem_unidade: [] });
  vi.mocked(requireRole).mockResolvedValue({ ok: true, user: { id: USER, idioma: "pt-BR" }, org: { orgId: ORG, name: "O", role: "admin" } } as never);
});

describe("PATCH /settings/unit-access", () => {
  it("exige admin", async () => {
    vi.mocked(requireRole).mockResolvedValue({ ok: false, response: new Response("{}", { status: 403 }) } as never);
    const db = banco({});
    expect((await PATCH(req({ enabled: true }))).status).toBe(403);
    expect(db.updates).toHaveLength(0);
    expect(vi.mocked(requireRole).mock.calls[0]![0]).toBe("admin");
  });

  it("ligar SEM o isolamento por departamento → 409 department_isolation_required, nada gravado", async () => {
    const db = banco({ visibility_mode: "all" });
    const r = await PATCH(req({ enabled: true }));
    expect(r.status).toBe(409);
    expect((await r.json()).error.code).toBe("department_isolation_required");
    expect(db.updates).toHaveLength(0);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });

  it("ligar COM o isolamento liga, preserva as outras chaves e audita antes/depois", async () => {
    const db = banco({ visibility_mode: "all", department_isolation: { enabled: true }, routing: { x: 1 } });
    expect((await PATCH(req({ enabled: true }))).status).toBe(200);
    expect(db.updates).toEqual([{ settings: { visibility_mode: "all", department_isolation: { enabled: true }, routing: { x: 1 }, unit_access: { enabled: true } } }]);
    expect(vi.mocked(audit)).toHaveBeenCalledWith(expect.objectContaining({ action: "unit_access.changed", metadata: { previous: false, new: true } }));
  });

  it("desligar é sempre permitido (mesmo com o isolamento desligado) e preserva as outras chaves de unit_access", async () => {
    const db = banco({ unit_access: { enabled: true, nota: "x" } });
    expect((await PATCH(req({ enabled: false }))).status).toBe(200);
    expect(db.updates).toEqual([{ settings: { unit_access: { enabled: false, nota: "x" } } }]);
  });

  it("o valor que já vale não grava nem audita", async () => {
    const db = banco({ department_isolation: { enabled: true }, unit_access: { enabled: true } });
    expect((await PATCH(req({ enabled: true }))).status).toBe(200);
    expect(db.updates).toHaveLength(0);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });

  it("só o booleano true conta: 'true' e 1 são recusados (422/400) e nada é gravado", async () => {
    const db = banco({ department_isolation: { enabled: true } });
    for (const enabled of ["true", 1, null]) expect((await PATCH(req({ enabled }))).status).toBeGreaterThanOrEqual(400);
    expect(db.updates).toHaveLength(0);
  });
});

describe("GET /settings/unit-access", () => {
  it("devolve o estado, o do isolamento e a prévia (o servidor calcula em modo leitura)", async () => {
    const db = banco({ department_isolation: { enabled: true } });
    const r = await GET(new NextRequest("http://localhost/api/v1/settings/unit-access"));
    expect(r.status).toBe(200);
    const corpo = (await r.json()).data;
    expect(corpo).toMatchObject({ enabled: false, department_isolation_enabled: true, preview: { operadores: 3 } });
    expect(corpo.pending_security.map((p: { id: string }) => p.id)).toEqual(PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO.map((p) => p.id));
    expect(db.rpcs).toEqual(["fn_unit_access_preview"]);
  });
});

describe("PATCH /settings/unit-access — pendências de segurança (spec 263, #276)", () => {
  const IDS = ["token_e_mcp_sem_funil", "varredura_de_card_funil_e_etapa"];

  it("ligar COM pendência aberta → 409 unit_access_blocked_by_pending_security com a lista, nada gravado nem auditado", async () => {
    vi.mocked(pendenciasReais).mockReturnValue(IDS);
    const db = banco({ department_isolation: { enabled: true } });
    const r = await PATCH(req({ enabled: true }));
    expect(r.status).toBe(409);
    const corpo = await r.json();
    expect(corpo.error.code).toBe("unit_access_blocked_by_pending_security");
    expect(corpo.error.details.pending).toEqual(IDS);
    expect(db.updates).toHaveLength(0);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });

  it("a trava vem ANTES do isolamento: sem isolamento e com pendência, o código é o da pendência", async () => {
    vi.mocked(pendenciasReais).mockReturnValue(IDS);
    const db = banco({ visibility_mode: "all" });
    const r = await PATCH(req({ enabled: true }));
    expect(r.status).toBe(409);
    expect((await r.json()).error.code).toBe("unit_access_blocked_by_pending_security");
    expect(db.updates).toHaveLength(0);
  });

  it("desligar é SEMPRE permitido, mesmo com pendência aberta", async () => {
    vi.mocked(pendenciasReais).mockReturnValue(IDS);
    const db = banco({ unit_access: { enabled: true } });
    expect((await PATCH(req({ enabled: false }))).status).toBe(200);
    expect(db.updates).toEqual([{ settings: { unit_access: { enabled: false } } }]);
  });

  it("com a lista vazia, ligar segue o fluxo de antes (isolamento exigido; com ele, liga)", async () => {
    vi.mocked(pendenciasReais).mockReturnValue([]);
    const sem = banco({});
    expect((await (await PATCH(req({ enabled: true }))).json()).error.code).toBe("department_isolation_required");
    expect(sem.updates).toHaveLength(0);
    const com = banco({ department_isolation: { enabled: true } });
    expect((await PATCH(req({ enabled: true }))).status).toBe(200);
    expect(com.updates).toHaveLength(1);
  });
});

describe("PATCH /settings/unit-access — estrutura (D-4)", () => {
  const FALTA = { numeros_sem_departamento_ou_funil: [{ id: "n1", nome: "Comercial" }], departamentos_sem_unidade: [{ id: "d1", nome: "Financeiro" }] };

  it("ligar com número sem departamento/funil ou departamento sem unidade → 409 unit_access_requires_structure com a lista, nada gravado", async () => {
    vi.mocked(lerEstruturaFaltante).mockResolvedValue(FALTA);
    const db = banco({ department_isolation: { enabled: true } });
    const r = await PATCH(req({ enabled: true }));
    expect(r.status).toBe(409);
    const corpo = await r.json();
    expect(corpo.error.code).toBe("unit_access_requires_structure");
    expect(corpo.error.details.missing).toEqual(FALTA);
    expect(db.updates).toHaveLength(0);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });

  it("desligar não olha a estrutura", async () => {
    vi.mocked(lerEstruturaFaltante).mockResolvedValue(FALTA);
    const db = banco({ unit_access: { enabled: true } });
    expect((await PATCH(req({ enabled: false }))).status).toBe(200);
    expect(db.updates).toHaveLength(1);
  });

  it("o GET devolve a estrutura que falta, para o assistente mostrar", async () => {
    vi.mocked(lerEstruturaFaltante).mockResolvedValue(FALTA);
    banco({});
    const r = await GET(new NextRequest("http://localhost/api/v1/settings/unit-access"));
    expect((await r.json()).data.missing_structure).toEqual(FALTA);
  });
});
