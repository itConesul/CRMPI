/**
 * `GET /agenda/agendamentos/[id]` — a PROPRIEDADE que classifica a rota na varredura de visibilidade (#67, T3.5,
 * `sessao-primeiro`).
 *
 * A rota lê `followup_enrollments` (e o recibo de recuperação) com client ADMIN, mas só DEPOIS de provar pela SESSÃO que a pessoa
 * enxerga o compromisso (`calendar_appointments`, com a RLS valendo). Dispensa a função porque a RLS já é a defesa: o filho é lido
 * por id de uma linha que a pessoa provou ver. O que este teste mede, pelo comportamento: compromisso que a sessão não devolve é
 * 404 e NENHUM client admin é criado; só com a linha provada o admin entra.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "22222222-2222-4222-8222-222222222222";
const ID = "55555555-5555-4555-8555-555555555555";
const ENR = "66666666-6666-4666-8666-666666666666";

let compromissoDaSessao: Record<string, unknown> | null = null;
let adminCriado = 0;
const tabelasDaSessao: string[] = [];
const tabelasDoAdmin: string[] = [];
const ordem: string[] = [];

const linha = {
  id: ID,
  title: "t",
  location_kind: "presencial",
  contact_id: null,
  revision: 1,
  revision_started_at: "2026-01-01T00:00:00Z",
  meeting_delivery: null,
  owner_user_id: "outro",
  google_local_revision: "1",
  google_synced_local_revision: "1",
  google_conflict: null,
};

// O CLIENTE é um objeto comum; só a CADEIA é thenable e resolve com o dado da tabela.
const cliente = (quem: "sessao" | "admin"): unknown => ({
  from: (tabela: string) => {
    (quem === "sessao" ? tabelasDaSessao : tabelasDoAdmin).push(tabela);
    ordem.push(`${quem}:${tabela}`);
    const dado =
      quem === "sessao" && tabela === "calendar_appointments"
        ? compromissoDaSessao
        : tabela === "appointment_recovery_receipts"
          ? { result: "r", enrollment_id: ENR, invalidated_at: null, recorded_at: "2026-01-01T00:00:00Z" }
          : tabela === "followup_enrollments"
            ? { status: "active", cancel_reason: null }
            : null;
    const cadeia: unknown = new Proxy(() => undefined, {
      get: (_t, k) => (k === "then" ? (ok: (v: unknown) => unknown) => ok({ data: dado, error: null }) : () => cadeia),
    });
    return cadeia;
  },
});

vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async () => ({ ok: true, user: { id: "u", idioma: "pt-BR" }, org: { orgId: ORG, role: "viewer" } })),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => cliente("sessao") }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    adminCriado += 1;
    return cliente("admin");
  },
}));

import { GET } from "./route";

const chamar = () => GET(new Request(`http://localhost/api/v1/agenda/agendamentos/${ID}`), { params: Promise.resolve({ id: ID }) });

beforeEach(() => {
  compromissoDaSessao = null;
  adminCriado = 0;
  tabelasDaSessao.length = 0;
  tabelasDoAdmin.length = 0;
  ordem.length = 0;
});

describe("agenda/agendamentos/[id] — a sessão prova o compromisso ANTES de qualquer client admin", () => {
  it("a sessão não devolve o compromisso (a RLS o esconde): 404 e o client admin NEM É CRIADO", async () => {
    compromissoDaSessao = null;
    const res = await chamar();

    expect(res.status).toBe(404);
    expect(adminCriado).toBe(0);
    expect(tabelasDoAdmin).toEqual([]);
  });

  it("id que não é uuid: 404 sem tocar em client nenhum", async () => {
    const res = await GET(new Request("http://localhost/x"), { params: Promise.resolve({ id: "nao-e-uuid" }) });

    expect(res.status).toBe(404);
    expect(adminCriado).toBe(0);
    expect(tabelasDaSessao).toEqual([]);
  });

  it("a sessão devolve o compromisso: só então o admin lê o recibo e o followup, nessa ordem", async () => {
    compromissoDaSessao = linha;
    const res = await chamar();

    expect(res.status).toBe(200);
    expect(adminCriado).toBeGreaterThanOrEqual(1);
    expect(ordem[0]).toBe("sessao:calendar_appointments");
    expect(ordem.findIndex((o) => o.startsWith("admin:"))).toBeGreaterThan(0);
    expect(tabelasDoAdmin).toContain("followup_enrollments");
  });
});
