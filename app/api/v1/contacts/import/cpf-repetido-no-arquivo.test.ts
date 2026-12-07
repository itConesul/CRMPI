// @vitest-environment node
/**
 * Importação CSV com CPF (revisão do #266): a segunda linha com o MESMO CPF e outro telefone é contada em
 * `skipped_duplicates`, e uma primeira linha recusada não esconde a seguinte, que é válida.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { CPF_ENCRYPTION_KEY: "k3y-de-teste-com-mais-de-trinta-e-dois-caracteres==" } }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: async () => null }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () => ({
    ok: true,
    user: { id: "u1", idioma: "pt-BR" },
    org: { orgId: "11111111-1111-4111-8111-111111111111", role: "agent" },
  }),
}));

const inserts: Array<Record<string, unknown>> = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from() {
      let inserindo = false;
      const chain: unknown = new Proxy(
        {},
        {
          get(_t, prop: string) {
            if (prop === "then") {
              return (res: (v: unknown) => unknown) =>
                res({ data: inserindo ? { id: `c${inserts.length}`, display_name: null, phone_number: null } : [], error: null });
            }
            return (...args: unknown[]) => {
              if (prop === "insert") {
                inserindo = true;
                inserts.push(args[0] as Record<string, unknown>);
              }
              return chain;
            };
          },
        },
      );
      return chain;
    },
    rpc: async () => ({ error: null }),
  }),
}));

import { NextRequest } from "next/server";

import { POST } from "./route";

const CPF = "529.982.247-25";

/** Multipart montado à mão: o `FormData` do jsdom não é reconhecido pelo undici (ver leads-import-route.test.ts). */
async function importar(csv: string) {
  const B = "----FronteiraDeTesteDeImportacaoCpf";
  const CRLF = "\r\n";
  const corpo =
    `--${B}${CRLF}Content-Disposition: form-data; name="file"; filename="contatos.csv"${CRLF}Content-Type: text/csv${CRLF}${CRLF}` +
    `${csv}${CRLF}--${B}--${CRLF}`;
  const res = await POST(
    new NextRequest("http://x/api/v1/contacts/import", {
      method: "POST",
      headers: { "content-type": `multipart/form-data; boundary=${B}` },
      body: corpo,
    }),
  );
  const resposta = await res.json();
  if (!resposta.data) throw new Error(JSON.stringify(resposta));
  return resposta.data as { total_linhas: number; imported: number; skipped_duplicates: number; errors: unknown[] };
}

beforeEach(() => {
  inserts.length = 0;
});

describe("importação: o mesmo CPF no arquivo", () => {
  it("duas linhas, telefones diferentes, mesmo CPF: entra uma e a outra conta como duplicada", async () => {
    const r = await importar(`nome,telefone,cpf\nAna,11988887777,${CPF}\nAna B,11977776666,${CPF}\n`);
    expect(r.imported).toBe(1);
    expect(r.skipped_duplicates).toBe(1);
    expect(r.errors).toHaveLength(0);
    expect(r.total_linhas).toBe(r.imported + r.skipped_duplicates + r.errors.length);
  });

  it("primeira linha recusada pelo schema NÃO esconde a segunda, que é válida", async () => {
    // E-mail com pontos seguidos: passa no mapeador do CSV e é recusado pelo `contactCreateSchema`.
    const r = await importar(`nome,email,telefone,cpf
Ana,a..b@x.com,11988887777,${CPF}
Ana B,,11977776666,${CPF}
`);
    expect(r.errors).toHaveLength(1);
    expect(r.imported).toBe(1);
    expect(r.skipped_duplicates).toBe(0);
  });
});
