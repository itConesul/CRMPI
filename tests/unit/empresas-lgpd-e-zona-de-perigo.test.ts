/**
 * #171, T6 — a empresa entra nas duas pontas que têm lista fixa: o apagamento de dados operacionais
 * (Q3) e a exportação LGPD do titular.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { collectExportData } from "@/lib/lgpd/export-collector";
import { RAIZES_DO_APAGAMENTO } from "@/lib/settings/apagar-dados-operacionais";

const ORG = "22222222-2222-4222-8222-222222222222";
const CONTATO = "33333333-3333-4333-8333-333333333333";
const EMPRESA = "44444444-4444-4444-8444-444444444444";

const consultas: Array<{ tabela: string; filtros: Record<string, unknown> }> = [];
let empresaDoContato: string | null = EMPRESA;

/** Dublê do client: toda cadeia devolve vazio, menos `contacts` e `crm_companies`. */
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from(tabela: string) {
      const filtros: Record<string, unknown> = {};
      consultas.push({ tabela, filtros });
      const unica =
        tabela === "contacts"
          ? { id: CONTATO, company_id: empresaDoContato, tags: [], created_at: "2026-01-01T00:00:00Z" }
          : tabela === "crm_companies"
            ? { name: "Padaria Sol", legal_name: "Sol LTDA", cnpj: "12345678000195" }
            : null;
      const cadeia: Record<string, unknown> = new Proxy(
        {},
        {
          get(_alvo, metodo: string) {
            if (metodo === "then") {
              return (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(resolve);
            }
            if (metodo === "maybeSingle" || metodo === "single") {
              return async () => ({ data: unica, error: null });
            }
            return (coluna: string, valor: unknown) => {
              if (metodo === "eq") filtros[coluna] = valor;
              return cadeia;
            };
          },
        },
      );
      return cadeia;
    },
  }),
}));

const exportar = () =>
  collectExportData({ organizationId: ORG, requestId: "req-1", contactId: CONTATO, externalCustomerId: null });

beforeEach(() => {
  consultas.length = 0;
  empresaDoContato = EMPRESA;
});

describe("exportação LGPD", () => {
  it("traz nome, razão social e CNPJ da empresa vinculada, lida com filtro de organização", async () => {
    const payload = await exportar();
    expect(payload.company).toEqual({ name: "Padaria Sol", legal_name: "Sol LTDA", cnpj: "12345678000195" });
    expect(consultas.find((c) => c.tabela === "crm_companies")?.filtros).toEqual({
      organization_id: ORG,
      id: EMPRESA,
    });
  });

  it("sem vínculo, não consulta empresas", async () => {
    empresaDoContato = null;
    const payload = await exportar();
    expect(payload.company).toBeNull();
    expect(consultas.some((c) => c.tabela === "crm_companies")).toBe(false);
  });
});

describe("zona de perigo", () => {
  it("apaga as empresas, depois dos contatos (Q3)", () => {
    const ordem = RAIZES_DO_APAGAMENTO.map((r) => r.tabela as string);
    expect(ordem.indexOf("crm_companies")).toBeGreaterThan(ordem.indexOf("contacts"));
  });
});
