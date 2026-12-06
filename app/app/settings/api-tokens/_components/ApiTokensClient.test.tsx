import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiTokensClient } from "./ApiTokensClient";

/** Criar token pela tela exige escolher o alcance (#67, T3.6, T7, CA-11). */
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("@/hooks/i18n/useLocaleDeData", () => ({ useTagDeIdioma: () => "pt-BR" }));
vi.mock("@/components/feedback/ApiErrorToast", () => ({ showApiError: vi.fn() }));

const fetcher = vi.fn();
const resposta = (data: unknown) => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ data }), text: async () => JSON.stringify({ data }) });
const posts = () => fetcher.mock.calls.filter(([, i]) => i?.method === "POST").map(([u, i]) => [u, JSON.parse(i.body as string)]);

beforeEach(() => {
  fetcher.mockReset();
  fetcher.mockImplementation(async (url: string, init?: { method?: string }) => {
    if (url === "/api/v1/departments") return resposta([{ id: "d1", name: "Comercial" }, { id: "d2", name: "Suporte" }]);
    if (init?.method === "POST") return resposta({ id: "t", name: "x", prefix: "p", scopes: [], plaintext: "dsk_x", _warning: "", department_scope: "organization", department_ids: [] });
    return resposta([
      { id: "t1", name: "Integração A", prefix: "aa", scopes: ["mcp:read"], last_used_at: null, expires_at: null, revoked_at: null, created_at: "2026-12-01", department_scope: "departments", department_ids: ["d1"] },
      { id: "t2", name: "Integração B", prefix: "bb", scopes: ["mcp:read"], last_used_at: null, expires_at: null, revoked_at: null, created_at: "2026-12-01", department_scope: "departments", department_ids: [] },
      { id: "t3", name: "Integração C", prefix: "cc", scopes: ["mcp:read"], last_used_at: null, expires_at: null, revoked_at: null, created_at: "2026-12-01", department_scope: "organization", department_ids: [] },
    ]);
  });
  vi.stubGlobal("fetch", fetcher);
});

function montar() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={queryClient}><ApiTokensClient /></QueryClientProvider>);
}

async function abrirEPreencher() {
  await screen.findByText("Integração A");
  fireEvent.click(screen.getByRole("button", { name: "Criar token" }));
  fireEvent.change(await screen.findByLabelText("Nome"), { target: { value: "Novo token" } });
  fireEvent.click(screen.getByRole("button", { name: /mcp:read/ }));
}

describe("API tokens: o alcance", () => {
  it("a lista mostra o alcance de cada token", async () => {
    montar();
    await screen.findByText("Integração A");
    await waitFor(() => expect(screen.getAllByTestId("token-alcance").map((c) => c.textContent)).toEqual(["Comercial", "Só conversas sem departamento", "Empresa inteira"]));
  });

  it("sem escolher o alcance não cria: nenhuma opção vem marcada e o botão fica desabilitado", async () => {
    montar();
    await abrirEPreencher();
    for (const r of screen.getAllByRole("radio")) expect((r as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole("button", { name: "Criar" }) as HTMLButtonElement).disabled).toBe(true);
    expect(posts()).toEqual([]);
  });

  it("departamentos escolhidos vão no corpo; empresa inteira vai sem departamento", async () => {
    montar();
    await abrirEPreencher();
    fireEvent.click(screen.getByLabelText("Departamentos escolhidos"));
    fireEvent.click(await screen.findByLabelText("Suporte"));
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]![1]).toMatchObject({ department_scope: "departments", department_ids: ["d2"] });

    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    await abrirEPreencher();
    fireEvent.click(screen.getByLabelText("Empresa inteira"));
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()[1]![1]).toMatchObject({ department_scope: "organization" });
    expect(posts()[1]![1]).not.toHaveProperty("department_ids");
  });
});
