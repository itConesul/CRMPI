import { beforeEach, expect, it, vi } from "vitest";

/** Convite com departamento (regra do piloto, 2026-12-22): quem aceita entra nos departamentos que ainda existem na organização. */
const h = vi.hoisted(() => ({
  audit: vi.fn(),
  rpc: vi.fn(),
  existentes: [] as string[],
  upserts: [] as unknown[],
  filtroOrg: [] as string[],
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn() }) }));
vi.mock("@/lib/audit", () => ({ audit: h.audit }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: h.rpc,
    from: (tabela: string) => {
      if (tabela === "departments") {
        return {
          select: () => ({
            eq: (_c: string, org: string) => {
              h.filtroOrg.push(org);
              return { in: async (_c2: string, ids: string[]) => ({ data: ids.filter((i) => h.existentes.includes(i)).map((id) => ({ id })), error: null }) };
            },
          }),
        };
      }
      if (tabela === "department_members") return { upsert: async (linhas: unknown) => (h.upserts.push(linhas), { error: null }) };
      throw new Error(tabela);
    },
  }),
}));

import { vincularConvidado } from "./vincular-convidado";

const ORG = "a2190000-0000-4000-8000-000000000001";
const D1 = "a2190000-0000-4000-8000-0000000000d1";
const D_APAGADO = "a2190000-0000-4000-8000-0000000000d2";
const payload = { invite_id: "a2190000-0000-4000-8000-000000000003", email: "x@y.test", organization_id: ORG, role: "agent", exp: 9e9 };

beforeEach(() => {
  vi.resetAllMocks();
  h.upserts.length = 0;
  h.filtroOrg.length = 0;
  h.existentes = [D1];
  h.rpc.mockResolvedValue({ data: { changed: true, id: "m1" }, error: null });
});

it("põe quem aceitou nos departamentos do convite que ainda existem, na organização do token", async () => {
  expect(await vincularConvidado("u1", { ...payload, department_ids: [D1, D_APAGADO] })).toEqual({ ok: true });
  expect(h.filtroOrg).toEqual([ORG]);
  expect(h.upserts).toEqual([[{ organization_id: ORG, department_id: D1, user_id: "u1" }]]);
  expect(h.audit.mock.calls[0]![0].metadata.department_ids).toEqual([D1]);
});

it("convite sem departamento não toca em department_members", async () => {
  await vincularConvidado("u1", payload);
  expect(h.upserts).toEqual([]);
});

it("convite inválido não põe ninguém em departamento", async () => {
  h.rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
  expect(await vincularConvidado("u1", { ...payload, department_ids: [D1] })).toEqual({ ok: false, error: "invalid_or_expired" });
  expect(h.upserts).toEqual([]);
});
