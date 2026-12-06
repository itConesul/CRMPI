import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { InterruptorDeIsolamento } from "./_isolamento";

/** O interruptor do isolamento (#67, T6b): ligar pede confirmação com as consequências; desligar não. */
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const patch = vi.fn(async (_url: string, _corpo: unknown) => ({}));
vi.mock("@/lib/api/client", () => ({ apiClient: { patch: (url: string, corpo: unknown) => patch(url, corpo) } }));

beforeEach(() => patch.mockClear());

describe("interruptor do isolamento", () => {
  it("ligar mostra o que muda e só grava depois de confirmar", async () => {
    render(<InterruptorDeIsolamento ligado={false} tokensRestritos={2} />);
    fireEvent.click(screen.getByRole("button", { name: "Ligar isolamento" }));
    expect(screen.getByTestId("isolamento-tokens").textContent).toContain("2 token(s)");
    expect(patch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("isolamento-confirmar"));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/api/v1/settings/department-isolation", { enabled: true }));
  });

  it("cancelar não grava", () => {
    render(<InterruptorDeIsolamento ligado={false} tokensRestritos={0} />);
    fireEvent.click(screen.getByRole("button", { name: "Ligar isolamento" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByTestId("isolamento-confirmacao")).toBeNull();
    expect(patch).not.toHaveBeenCalled();
  });

  it("contagem que falhou é dita, nunca mostrada como zero", () => {
    render(<InterruptorDeIsolamento ligado={false} tokensRestritos={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Ligar isolamento" }));
    expect(screen.getByTestId("isolamento-tokens").textContent).toBe("Não foi possível contar os tokens de API que ficam restritos.");
  });

  it("ligado: desligar grava direto", async () => {
    render(<InterruptorDeIsolamento ligado tokensRestritos={2} />);
    expect(screen.getByTestId("isolamento-estado").textContent).toBe("Ligado");
    fireEvent.click(screen.getByRole("button", { name: "Desligar isolamento" }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/api/v1/settings/department-isolation", { enabled: false }));
  });
});
