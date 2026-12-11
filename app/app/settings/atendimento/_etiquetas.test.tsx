import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CORES_DA_ETIQUETA } from "@/lib/conversas/cores-da-etiqueta";

import { EtiquetasSecao } from "./_etiquetas";

/**
 * A seção "Etiquetas das conversas" (PRD-06 / #72, T4): o que a tela manda para a rota. O servidor é provado em
 * `app/api/v1/conversation-tags/route.test.ts`; a jornada inteira (gerente cria, atendente aplica, cor na lista), no e2e da T5.
 */

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const AZUL = CORES_DA_ETIQUETA.find((c) => c.id === "azul")!;
const fetcher = vi.fn();

const resposta = (data: unknown, status = 200) => ({
  ok: status < 400,
  status,
  headers: new Headers(),
  json: async () => ({ data }),
  text: async () => JSON.stringify({ data }),
});

const escritas = () =>
  fetcher.mock.calls
    .filter(([, init]) => init?.method && init.method !== "GET")
    .map(([url, init]) => [init.method, url, JSON.parse(init.body as string)]);

beforeEach(() => {
  fetcher.mockReset();
  fetcher.mockImplementation(async () => resposta([]));
  vi.stubGlobal("fetch", fetcher);
});

function montar(tags: string[] = [], colors: Record<string, string> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <EtiquetasSecao initialTags={tags} initialColors={colors} />
    </QueryClientProvider>,
  );
}

describe("EtiquetasSecao", () => {
  it("sem mudança, o botão de salvar está desligado", () => {
    montar(["vip"], { vip: AZUL.hex });
    expect(screen.getByTestId("etiquetas-salvar")).toBeDisabled();
  });

  it("incluir, pintar e salvar manda `PUT` com a lista e a cor da paleta", async () => {
    montar();
    fireEvent.change(screen.getByTestId("etiqueta-nova"), { target: { value: "  Urgente " } });
    fireEvent.click(screen.getByTestId("etiqueta-incluir"));
    // normalizada como o vocabulário normaliza: trim + minúscula
    fireEvent.click(screen.getByTestId(`etiqueta-cor-urgente-${AZUL.id}`));
    fireEvent.click(screen.getByTestId("etiquetas-salvar"));
    await waitFor(() => expect(escritas()).toHaveLength(1));
    expect(escritas()[0]).toEqual(["PUT", "/api/v1/conversation-tags", { tags: ["urgente"], colors: { urgente: AZUL.hex } }]);
  });

  it("retirar uma etiqueta leva a cor dela junto; a outra fica", async () => {
    montar(["vip", "urgente"], { vip: AZUL.hex, urgente: AZUL.hex });
    fireEvent.click(screen.getByTestId("etiqueta-retirar-vip"));
    fireEvent.click(screen.getByTestId("etiquetas-salvar"));
    await waitFor(() => expect(escritas()).toHaveLength(1));
    expect(escritas()[0]![2]).toEqual({ tags: ["urgente"], colors: { urgente: AZUL.hex } });
  });

  it("'Sem cor' tira a cor sem tirar a etiqueta", async () => {
    montar(["vip"], { vip: AZUL.hex });
    fireEvent.click(screen.getByTestId("etiqueta-cor-vip-nenhuma"));
    fireEvent.click(screen.getByTestId("etiquetas-salvar"));
    await waitFor(() => expect(escritas()).toHaveLength(1));
    expect(escritas()[0]![2]).toEqual({ tags: ["vip"], colors: {} });
  });

  it("repetida e vazia são recusadas na tela, sem ir ao servidor", () => {
    montar(["vip"]);
    fireEvent.change(screen.getByTestId("etiqueta-nova"), { target: { value: "VIP" } });
    fireEvent.click(screen.getByTestId("etiqueta-incluir"));
    expect(screen.getByTestId("etiqueta-erro")).toHaveTextContent("Essa etiqueta já está na lista.");
    fireEvent.change(screen.getByTestId("etiqueta-nova"), { target: { value: "   " } });
    fireEvent.click(screen.getByTestId("etiqueta-incluir"));
    expect(screen.getByTestId("etiqueta-erro")).toHaveTextContent("Escreva o nome da etiqueta");
    expect(escritas()).toHaveLength(0);
  });

  it("a etiqueta com cor é pintada com a cor da paleta e o texto calculado; sem cor, fica neutra", () => {
    montar(["vip", "outra"], { vip: AZUL.hex });
    const pintada = screen.getByTestId("etiqueta-previa-vip");
    expect(pintada.style.backgroundColor).not.toBe("");
    expect(screen.getByTestId("etiqueta-previa-outra").style.backgroundColor).toBe("");
  });
});
