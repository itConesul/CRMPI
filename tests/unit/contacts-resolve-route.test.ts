/**
 * POST /api/v1/contacts/resolve (spec negocio-como-centro, T2a).
 * Prende o contrato da rota: papel mínimo, corpo vazio é 422, o suporte não consulta, e — o que importa na LGPD — a
 * resposta NÃO devolve o CPF, o telefone nem o e-mail consultados, nem quando a consulta quebra.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createClient } from "@/lib/supabase/server";
import { ROLE_RANK, type AuthUser, type Role } from "@/lib/auth/types";

vi.mock("@/lib/env", () => ({ env: { CPF_ENCRYPTION_KEY: "k3y-de-teste-com-mais-de-trinta-e-dois-caracteres==" } }));
vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { POST } from "@/app/api/v1/contacts/resolve/route";

const ORG = "22222222-2222-4222-8222-222222222222";
const CPF = "529.982.247-25";

function sessao(papel: Role) {
  const user = { id: "u1", email: "a@x.co", organizations: [] } as unknown as AuthUser;
  vi.mocked(requireRole).mockImplementation(async (min: Role) =>
    ROLE_RANK[papel] >= ROLE_RANK[min]
      ? { ok: true, user, org: { orgId: ORG, name: "Org", role: papel } }
      : { ok: false, response: fail("forbidden_role", `Requer role >= ${min}.`, 403, {}) },
  );
}

/** Cliente que devolve `linhas` para qualquer consulta de contato/empresa, ou erro quando `quebra`. */
function banco(linhas: Array<{ id: string }>, quebra = false) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const q: any = {
    select: () => q,
    eq: () => q,
    in: () => q,
    ilike: () => q,
    is: () => q,
    limit: () => q,
    maybeSingle: () => Promise.resolve({ data: null, error: null }),
    then: (res: (v: unknown) => unknown) =>
      Promise.resolve(quebra ? { data: null, error: { message: `falhou com ${CPF}` } } : { data: linhas, error: null }).then(res),
  };
  vi.mocked(createClient).mockResolvedValue({
    from: () => q,
    rpc: () => Promise.resolve({ data: false, error: null }),
  } as never);
}

const pedido = (corpo: unknown) =>
  new NextRequest("http://localhost/api/v1/contacts/resolve", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireSupportWrite).mockResolvedValue(null);
  sessao("agent");
  banco([]);
});

describe("POST /contacts/resolve", () => {
  it("viewer é barrado (403) e nada é consultado", async () => {
    sessao("viewer");
    const res = await POST(pedido({ person: { email: "a@b.co" } }));
    expect(res.status).toBe(403);
    expect(createClient).not.toHaveBeenCalled();
  });

  it("acompanhamento de suporte é barrado antes de tudo", async () => {
    vi.mocked(requireSupportWrite).mockResolvedValue(fail("support_read_only", "somente leitura", 403, {}));
    const res = await POST(pedido({ person: { email: "a@b.co" } }));
    expect(res.status).toBe(403);
    expect(requireRole).not.toHaveBeenCalled();
  });

  it("corpo sem person nem company é 422", async () => {
    expect((await POST(pedido({}))).status).toBe(422);
  });

  it("acha a pessoa e a empresa e devolve só ids e o motivo do achado", async () => {
    banco([{ id: "p1" }]);
    const res = await POST(pedido({ person: { email: "a@b.co" }, company: { cnpj: "12.345.678/0001-95" } }));
    expect(res.status).toBe(200);
    const corpo = (await res.json()) as { data: { person: unknown; company: unknown } };
    expect(corpo.data.person).toEqual({ status: "achou", campo: "email", contact_id: "p1" });
    expect(corpo.data.company).toEqual({ status: "achou", campo: "cnpj", company_id: "p1" });
  });

  it("a resposta nunca repete o CPF, o telefone nem o e-mail consultados", async () => {
    banco([{ id: "p1" }]);
    const res = await POST(pedido({ person: { cpf: CPF, phone: "+5511987654321", email: "segredo@b.co" } }));
    const texto = await res.text();
    expect(texto).not.toMatch(/52998224725|529\.982|987654321|segredo@b\.co/);
  });

  it("se a consulta quebra, é 500 genérico e a mensagem do erro (que tinha o CPF) não vaza", async () => {
    banco([], true);
    const res = await POST(pedido({ person: { cpf: CPF } }));
    expect(res.status).toBe(500);
    const texto = await res.text();
    expect(texto).not.toMatch(/52998224725|529\.982/);
  });
});
