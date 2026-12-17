/**
 * POST /api/v1/leads honra `Idempotency-Key` (CA-9 da spec negocio-como-centro; CLAUDE.md: TTL 24 h), para o cadastro simples
 * E para o composto. Antes da T2b o header era ignorado nesta rota.
 *
 * Prova pela rota: a mesma chave duas vezes devolve o MESMO negócio e o handler (que cria pessoa, empresa e negócio) roda UMA
 * vez; outro corpo com a mesma chave é 409 e não cria; sem chave, cada envio cria um negócio novo (RF-3).
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { ROLE_RANK, type AuthUser, type Role } from "@/lib/auth/types";

vi.mock("@/lib/env", () => ({ env: { CPF_ENCRYPTION_KEY: "k3y-de-teste-com-mais-de-trinta-e-dois-caracteres==" } }));
vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/app/api/v1/leads/_handler", () => ({ createLeadHandler: vi.fn() }));

import { createLeadHandler } from "@/app/api/v1/leads/_handler";
import { POST } from "@/app/api/v1/leads/route";

const ORG = "22222222-2222-4222-8222-222222222222";
const OUTRA_ORG = "33333333-3333-4333-8333-333333333333";
const FUNIL = "44444444-4444-4444-8444-444444444444";
const ETAPA = "55555555-5555-4555-8555-555555555555";
const CHAVE = "0270cccc-0000-4000-8000-000000000001";

interface Linha {
  organization_id: string;
  created_by: string;
  key: string;
  endpoint: string;
  request_hash: string;
  response_body: unknown;
  expires_at: string;
}

/** A tabela `idempotency_keys` em memória, com a mesma regra do banco: única por (organização, chave, endpoint). */
let tabela: Linha[];

function banco() {
  // P1d-3: a SESSÃO não toca em `idempotency_keys` (sem política e sem GRANT para `authenticated`). Quem lê e grava o recibo é o
  // cliente de serviço, e a sessão que tentasse explodiria aqui.
  vi.mocked(createClient).mockResolvedValue({
    from: (nome: string) => {
      throw new Error(`a sessão não deve tocar em tabela nenhuma neste caminho: ${nome}`);
    },
  } as never);
  vi.mocked(createAdminClient).mockReturnValue({
    from: (nome: string) => {
      if (nome !== "idempotency_keys") throw new Error(`tabela inesperada: ${nome}`);
      const filtros: Record<string, string> = {};
      let apos: string | null = null;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const q: any = {
        select: () => q,
        eq: (c: string, v: string) => ((filtros[c] = v), q),
        gt: (_c: string, v: string) => ((apos = v), q),
        maybeSingle: () =>
          Promise.resolve({
            data:
              tabela.find(
                (l) =>
                  l.organization_id === filtros.organization_id &&
                  l.created_by === filtros.created_by &&
                  l.key === filtros.key &&
                  l.endpoint === filtros.endpoint &&
                  (apos === null || l.expires_at > apos),
              ) ?? null,
            error: null,
          }),
        insert: (l: Omit<Linha, "expires_at">) => {
          const existe = tabela.some((t) => t.organization_id === l.organization_id && t.key === l.key && t.endpoint === l.endpoint);
          if (existe) return Promise.resolve({ error: { code: "23505", message: "duplicate" } });
          tabela.push({ ...l, expires_at: new Date(Date.now() + 24 * 3600_000).toISOString() });
          return Promise.resolve({ error: null });
        },
      };
      return q;
    },
  } as never);
}

function sessao(org = ORG, papel: Role = "agent", id = "u1") {
  const user = { id, email: "a@x.co", organizations: [] } as unknown as AuthUser;
  vi.mocked(requireRole).mockImplementation(async (min: Role) =>
    ROLE_RANK[papel] >= ROLE_RANK[min]
      ? { ok: true, user, org: { orgId: org, name: "Org", role: papel } }
      : ({ ok: false, response: new Response(null, { status: 403 }) } as never),
  );
}

const COMPOSTO = {
  pipeline_id: FUNIL,
  stage_id: ETAPA,
  title: "Negócio composto",
  person: { new: { name: "Maria Souza", email: "maria@exemplo.com" } },
  company: { new: { name: "Empresa da Maria" } },
};
const SIMPLES = { pipeline_id: FUNIL, stage_id: ETAPA, title: "Negócio simples" };

function pedido(corpo: unknown, chave: string | null = CHAVE) {
  return new NextRequest("http://localhost/api/v1/leads", {
    method: "POST",
    headers: { "content-type": "application/json", ...(chave ? { "idempotency-key": chave } : {}) },
    body: JSON.stringify(corpo),
  });
}

let proximo: number;

beforeEach(() => {
  vi.clearAllMocks();
  tabela = [];
  proximo = 0;
  banco();
  sessao();
  vi.mocked(requireSupportWrite).mockResolvedValue(null);
  // Cada chamada ao handler "cria" um negócio com id novo (como cria pessoa e empresa novas).
  vi.mocked(createLeadHandler).mockImplementation(async () => ({ id: `lead-${++proximo}`, title: "x" }));
});

const corpoDe = async (r: Response) => ((await r.json()) as { data?: { id?: string }; error?: { code?: string } });

describe("POST /leads com Idempotency-Key", () => {
  for (const [nome, corpo] of [["composto", COMPOSTO], ["simples", SIMPLES]] as const) {
    it(`${nome}: a mesma chave duas vezes devolve o MESMO negócio e cria uma vez só`, async () => {
      const a = await POST(pedido(corpo));
      const b = await POST(pedido(corpo));
      expect(a.status).toBe(201);
      expect(b.status).toBe(200);
      expect(b.headers.get("Idempotent-Replay")).toBe("true");
      expect((await corpoDe(b)).data?.id).toBe((await corpoDe(a)).data?.id);
      // O handler é quem cria pessoa, empresa e negócio: rodou uma vez, então nada foi duplicado.
      expect(createLeadHandler).toHaveBeenCalledTimes(1);
    });
  }

  it("a mesma chave com OUTRO corpo é 409 idempotency_conflict e não cria", async () => {
    await POST(pedido(COMPOSTO));
    const r = await POST(pedido({ ...COMPOSTO, title: "Outro título" }));
    expect(r.status).toBe(409);
    expect((await corpoDe(r)).error?.code).toBe("idempotency_conflict");
    expect(createLeadHandler).toHaveBeenCalledTimes(1);
  });

  it("sem chave, cada envio cria um negócio novo (o sistema nunca deduplica o negócio)", async () => {
    const a = await POST(pedido(COMPOSTO, null));
    const b = await POST(pedido(COMPOSTO, null));
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(createLeadHandler).toHaveBeenCalledTimes(2);
    expect(tabela).toHaveLength(0);
  });

  it("a chave é por organização: a mesma chave em outra organização cria o seu próprio negócio", async () => {
    await POST(pedido(COMPOSTO));
    sessao(OUTRA_ORG);
    const r = await POST(pedido(COMPOSTO));
    expect(r.status).toBe(201);
    expect(createLeadHandler).toHaveBeenCalledTimes(2);
  });

  it("o recibo é DE QUEM criou: outra pessoa da mesma organização com a MESMA chave não recebe a resposta alheia", async () => {
    const a = await POST(pedido(COMPOSTO));
    sessao(ORG, "agent", "u2");
    const b = await POST(pedido(COMPOSTO));
    expect(b.status).toBe(201);
    expect(b.headers.get("Idempotent-Replay")).toBeNull();
    expect((await corpoDe(b)).data?.id).not.toBe((await corpoDe(a)).data?.id);
    // O handler rodou para as DUAS: a segunda pessoa criou o seu próprio negócio em vez de ler o recibo da primeira.
    expect(createLeadHandler).toHaveBeenCalledTimes(2);
  });

  it("o recibo grava QUEM criou e a organização da sessão, nunca do corpo", async () => {
    await POST(pedido({ ...COMPOSTO, organization_id: OUTRA_ORG }));
    expect(tabela).toHaveLength(1);
    expect(tabela[0]).toMatchObject({ organization_id: ORG, created_by: "u1" });
  });

  it("chave expirada (mais de 24 h) não reproduz: cria de novo", async () => {
    await POST(pedido(COMPOSTO));
    tabela[0]!.expires_at = new Date(Date.now() - 1000).toISOString();
    const r = await POST(pedido(COMPOSTO));
    expect(r.status).toBe(201);
    expect(createLeadHandler).toHaveBeenCalledTimes(2);
  });

  it("chave quando a criação falha: nada é guardado, e o retry tenta de novo", async () => {
    vi.mocked(createLeadHandler).mockRejectedValueOnce(Object.assign(new Error("x"), { status: 500 }));
    await expect(POST(pedido(COMPOSTO))).rejects.toBeDefined();
    expect(tabela).toHaveLength(0);
    const r = await POST(pedido(COMPOSTO));
    expect(r.status).toBe(201);
  });

  it("o corpo guardado não leva CPF, telefone nem e-mail da pessoa: só o que o handler devolveu", async () => {
    await POST(pedido({ ...COMPOSTO, person: { new: { name: "Maria", cpf: "529.982.247-25" } } }));
    expect(JSON.stringify(tabela)).not.toMatch(/52998224725|529\.982/);
  });
});
