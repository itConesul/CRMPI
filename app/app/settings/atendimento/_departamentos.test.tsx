import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DepartamentosSecao } from "./_departamentos";

/**
 * A seção "Departamentos" (PRD-01 / #67, T6): o que cada papel vê e o que a tela manda. O servidor é provado
 * nas rotas; a jornada inteira, no e2e.
 */

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const fetcher = vi.fn();
let vinculosFalham = false;

const resposta = (data: unknown, status = 200) => ({
  ok: status < 400,
  status,
  headers: new Headers(),
  json: async () => ({ data }),
  text: async () => JSON.stringify(status < 400 ? { data } : { error: { code: "internal_error", message: "falhou" } }),
});

const escritas = () =>
  fetcher.mock.calls
    .filter(([, init]) => init.method !== "GET")
    .map(([url, init]) => [init.method, url, init.body ? JSON.parse(init.body as string) : undefined]);

beforeEach(() => {
  vinculosFalham = false;
  fetcher.mockReset();
  fetcher.mockImplementation(async (url: string) => {
    if (url === "/api/v1/departments") {
      return resposta([
        { id: "s1", name: "Comercial" },
        { id: "s2", name: "Suporte" },
      ]);
    }
    if (url === "/api/v1/team") {
      return resposta([
        { user_id: "u1", full_name: "Ana", email: null },
        { user_id: "u2", full_name: null, email: "bia@x.test" },
      ]);
    }
    if (url.endsWith("/members")) return vinculosFalham ? resposta(null, 500) : resposta([{ user_id: "u1" }]);
    return resposta({});
  });
  vi.stubGlobal("fetch", fetcher);
});

async function montar(podeAdministrar = true) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <DepartamentosSecao podeAdministrar={podeAdministrar} conversasPorSetor={{ s1: 3 }} />
    </QueryClientProvider>,
  );
  await screen.findByTestId("departamento-Comercial");
}

const botao = (nome: string, indice = 0) => screen.getAllByRole("button", { name: nome })[indice]!;

describe("o que cada papel vê", () => {
  it("o manager define pessoas, mas não cria, renomeia, move nem apaga", async () => {
    await montar(false);
    expect(screen.queryByTestId("departamento-criar")).toBeNull();
    for (const nome of ["Renomear", "Mover conversas", "Apagar"]) {
      expect(screen.queryByRole("button", { name: nome })).toBeNull();
    }
    expect(botao("Pessoas")).toBeInTheDocument();
  });

  it("contagem que não veio aparece como — e não como zero", async () => {
    await montar();
    const [comercial, suporte] = screen.getAllByTestId("departamento-conversas");
    expect(comercial).toHaveTextContent("3");
    expect(suporte).toHaveTextContent("—");
  });
});

describe("o que a tela manda", () => {
  it("cria o setor com o nome sem espaços nas pontas", async () => {
    await montar();
    fireEvent.change(screen.getByTestId("departamento-novo"), { target: { value: "  Financeiro " } });
    fireEvent.click(screen.getByTestId("departamento-criar"));
    await waitFor(() => expect(escritas()).toEqual([["POST", "/api/v1/departments", { name: "Financeiro" }]]));
  });

  it("pessoas: parte do que está gravado e manda a lista inteira", async () => {
    await montar();
    fireEvent.click(botao("Pessoas"));
    expect(await screen.findByRole("checkbox", { name: "Ana" })).toBeChecked();
    expect(botao("Salvar pessoas")).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "bia@x.test" }));
    fireEvent.click(botao("Salvar pessoas"));
    await waitFor(() =>
      expect(escritas()).toEqual([["PUT", "/api/v1/departments/s1/members", { user_ids: ["u1", "u2"] }]]),
    );
  });

  it("sem conseguir ler os vínculos, não há como salvar (a lista vazia esvaziaria o setor)", async () => {
    vinculosFalham = true;
    await montar();
    fireEvent.click(botao("Pessoas"));
    expect(await screen.findByText("Não foi possível ler as pessoas do setor agora.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Salvar pessoas" })).toBeNull();
  });

  it("mover exige destino escolhido, e 'sem setor' é explícito", async () => {
    await montar();
    fireEvent.click(botao("Mover conversas"));
    expect(botao("Mover")).toBeDisabled();
    fireEvent.change(screen.getByTestId("departamento-destino"), { target: { value: "sem_setor" } });
    fireEvent.click(botao("Mover"));
    await waitFor(() => expect(escritas()).toEqual([["POST", "/api/v1/departments/s1/reassign", { sem_setor: true }]]));
  });

  it("apagar pede confirmação antes de ir ao servidor", async () => {
    await montar();
    fireEvent.click(botao("Apagar"));
    expect(escritas()).toEqual([]);
    fireEvent.click(screen.getByTestId("departamento-confirmar-apagar"));
    await waitFor(() => expect(escritas()).toEqual([["DELETE", "/api/v1/departments/s1", undefined]]));
  });
});
