/**
 * `GET` e `PUT /api/v1/departments/[id]/members` (#67, T5b): papel (decisão A: `manager`+), suporte somente leitura,
 * só membro ativo da organização, substituição da lista, audit só quando muda e filtro de organização.
 * As policies de `department_members` sob RLS são medidas em `tests/invariants/departamentos-estrutura.test.ts`.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createClient } from "@/lib/supabase/server";
import { criarBanco, type BancoEmMemoria } from "@/tests/helpers/banco-em-memoria";

const ORG = "22222222-2222-4222-8222-222222222222";
const OUTRA_ORG = "33333333-3333-4333-8333-333333333333";
const GESTOR = "11111111-1111-4111-8111-111111111111";
const SETOR = "55555555-5555-4555-8555-555555555555";
const ANA = "aaaaaaaa-0000-4000-8000-000000000001";
const BIA = "aaaaaaaa-0000-4000-8000-000000000002";
const REVOGADO = "aaaaaaaa-0000-4000-8000-000000000003";
const DE_FORA = "aaaaaaaa-0000-4000-8000-000000000004";

const ORDEM = ["viewer", "agent", "manager", "admin"];
let papel = "manager";
let suporteBloqueia = false;
const auditadas: Array<Record<string, unknown>> = [];

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/audit", () => ({
  audit: vi.fn(async (e: Record<string, unknown>) => {
    auditadas.push(e);
  }),
}));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async (minimo: string) =>
    ORDEM.indexOf(papel) >= ORDEM.indexOf(minimo)
      ? { ok: true, user: { id: GESTOR, idioma: "pt-BR" }, org: { orgId: ORG } }
      : { ok: false, response: new Response(null, { status: 403 }) },
  ),
}));
vi.mock("@/lib/impersonate/support", () => ({
  requireSupportWrite: vi.fn(async () => (suporteBloqueia ? new Response(null, { status: 403 }) : null)),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { GET, PUT } from "./route";

let banco: BancoEmMemoria;
const vinculo = (org: string, department: string, user: string) => ({
  organization_id: org,
  department_id: department,
  user_id: user,
  created_at: "2026-12-01T10:00:00Z",
});
const equipe = (org: string, user: string, revoked_at: string | null = null) => ({ organization_id: org, user_id: user, revoked_at });

beforeEach(() => {
  papel = "manager";
  suporteBloqueia = false;
  auditadas.length = 0;
  banco = criarBanco({
    departments: [{ id: SETOR, organization_id: ORG }],
    user_organizations: [
      equipe(ORG, ANA),
      equipe(ORG, BIA),
      equipe(ORG, REVOGADO, "2026-11-01T00:00:00Z"),
      equipe(OUTRA_ORG, DE_FORA),
    ],
    department_members: [vinculo(ORG, SETOR, ANA), vinculo(ORG, SETOR, REVOGADO)],
  });
  vi.mocked(createClient).mockResolvedValue(banco as never);
});

const params = (id = SETOR) => ({ params: Promise.resolve({ id }) });
const pedir = (corpo?: unknown) =>
  new NextRequest(`http://x/api/v1/departments/${SETOR}/members`, {
    method: corpo ? "PUT" : "GET",
    ...(corpo ? { body: JSON.stringify(corpo), headers: { "content-type": "application/json" } } : {}),
  });
const noSetor = () => (banco.tabelas.department_members ?? []).map((l) => l.user_id).sort();
const escritas = () => banco.operacoes.filter((o) => o.op !== "select");

describe("papel e suporte", () => {
  it("agent não lê nem substitui; manager sim", async () => {
    papel = "agent";
    expect((await GET(pedir(), params())).status).toBe(403);
    expect((await PUT(pedir({ user_ids: [] }), params())).status).toBe(403);
    expect(escritas()).toEqual([]);
    papel = "manager";
    expect((await GET(pedir(), params())).status).toBe(200);
  });

  it("suporte somente leitura não escreve", async () => {
    papel = "admin";
    suporteBloqueia = true;
    expect((await PUT(pedir({ user_ids: [BIA] }), params())).status).toBe(403);
    expect(banco.operacoes).toEqual([]);
  });
});

describe("GET", () => {
  it("devolve só quem ainda é membro ativo, filtrando a organização", async () => {
    const corpo = await (await GET(pedir(), params())).json();
    expect(corpo.data.map((m: { user_id: string }) => m.user_id)).toEqual([ANA]);
    for (const o of banco.operacoes) {
      expect(o.filtros).toContainEqual({ tipo: "eq", coluna: "organization_id", valor: ORG });
    }
  });

  it("setor de outra organização ou inexistente é 404", async () => {
    banco.tabelas.departments = [{ id: SETOR, organization_id: OUTRA_ORG }];
    expect((await GET(pedir(), params())).status).toBe(404);
    expect((await PUT(pedir({ user_ids: [] }), params())).status).toBe(404);
    expect(escritas()).toEqual([]);
  });
});

describe("PUT substitui a lista", () => {
  it("inclui quem falta, tira quem saiu (inclusive o vínculo velho do revogado) e audita os dois", async () => {
    const res = await PUT(pedir({ user_ids: [BIA, BIA] }), params());
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ user_ids: [BIA], added: 1, removed: 2 });
    expect(noSetor()).toEqual([BIA]);
    expect(auditadas).toHaveLength(1);
    expect(auditadas[0]).toMatchObject({
      action: "department.members_changed",
      organizationId: ORG,
      metadata: { added_user_ids: [BIA], removed_user_ids: [ANA, REVOGADO] },
    });
  });

  it.each([
    ["revogado", REVOGADO],
    ["de outra organização", DE_FORA],
  ])("pessoa %s: 422 dizendo quem, sem escrever nada", async (_nome, quem) => {
    const res = await PUT(pedir({ user_ids: [BIA, quem] }), params());
    expect(res.status).toBe(422);
    expect((await res.json()).error.details).toEqual({ user_ids: [quem] });
    expect(escritas()).toEqual([]);
  });

  it("a mesma lista não escreve nem audita", async () => {
    banco.tabelas.department_members = [vinculo(ORG, SETOR, ANA)];
    expect((await PUT(pedir({ user_ids: [ANA] }), params())).status).toBe(200);
    expect(escritas()).toEqual([]);
    expect(auditadas).toEqual([]);
  });

  it("corpo inválido é 422", async () => {
    expect((await PUT(pedir({ user_ids: ["x"] }), params())).status).toBe(422);
    expect((await PUT(pedir({}), params())).status).toBe(422);
  });

  it("erro do banco não leva o texto do Postgres ao cliente", async () => {
    banco.erros.department_members = 'new row violates row-level security policy for table "department_members"';
    const res = await PUT(pedir({ user_ids: [BIA] }), params());
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toMatch(/row-level|department_members/);
  });
});
