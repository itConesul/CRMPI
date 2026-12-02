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

const ENDERECO_DO_CONTATO = {
  postal_code: "30130-000",
  street: "Rua do Contato",
  street_number: "10",
  address_complement: "Ap 2",
  district: "Centro",
  city: "Belo Horizonte",
  state: "MG",
};
const ENDERECO_DA_EMPRESA = { ...ENDERECO_DO_CONTATO, street: "Rua da Empresa", street_number: "200", address_complement: null };
const INSCRICOES = { state_registration: "123.456.789-00", municipal_registration: "M-12/34" };

const consultas: Array<{ tabela: string; filtros: Record<string, unknown>; colunas?: string }> = [];
let empresaDoContato: string | null = EMPRESA;

/** Dublê do client: toda cadeia devolve vazio, menos `contacts` e `crm_companies`. */
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from(tabela: string) {
      const filtros: Record<string, unknown> = {};
      const entrada: (typeof consultas)[number] = { tabela, filtros };
      consultas.push(entrada);
      const unica =
        tabela === "contacts"
          ? { id: CONTATO, company_id: empresaDoContato, tags: [], created_at: "2026-01-01T00:00:00Z", ...ENDERECO_DO_CONTATO }
          : tabela === "crm_companies"
            ? { name: "Padaria Sol", legal_name: "Sol LTDA", cnpj: "12345678000195", ...ENDERECO_DA_EMPRESA, ...INSCRICOES }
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
              if (metodo === "select") entrada.colunas = coluna;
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
    expect(payload.company).toEqual({
      name: "Padaria Sol",
      legal_name: "Sol LTDA",
      cnpj: "12345678000195",
      address: ENDERECO_DA_EMPRESA,
      ...INSCRICOES,
    });
    expect(consultas.find((c) => c.tabela === "crm_companies")?.filtros).toEqual({
      organization_id: ORG,
      id: EMPRESA,
    });
  });

  it("traz o endereço do contato, parte por parte", async () => {
    const payload = await exportar();
    expect(payload.contact?.address).toEqual(ENDERECO_DO_CONTATO);
  });

  it("PEDE ao banco cada coluna de endereço e de inscrição (o dublê devolve a linha inteira, o select real não)", async () => {
    await exportar();
    const colunas = (tabela: string) => (consultas.find((c) => c.tabela === tabela)?.colunas ?? "").split(",").map((c) => c.trim());
    for (const c of Object.keys(ENDERECO_DO_CONTATO)) {
      expect(colunas("contacts"), c).toContain(c);
      expect(colunas("crm_companies"), c).toContain(c);
    }
    for (const c of Object.keys(INSCRICOES)) expect(colunas("crm_companies"), c).toContain(c);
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
