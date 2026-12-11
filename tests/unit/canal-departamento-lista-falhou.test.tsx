import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/**
 * Revisão do #268: se a lista de departamentos não carrega, o seletor de um número LIGADO a um setor não pode
 * mostrar "Sem departamento" como se estivesse desligado — fica desabilitado e diz o que houve.
 */
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: vi.fn(async () => { throw new Error("rede"); }), patch: vi.fn() },
}));

import { ChannelDepartment } from "@/components/connections/ChannelDepartment";

describe("ChannelDepartment com a lista de departamentos falhando", () => {
  it("desabilita o seletor e mostra o aviso", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ChannelDepartment channelId="c1" departmentId="d1" />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Não foi possível carregar os departamentos"));
    expect((screen.getByLabelText("Departamento do número") as HTMLSelectElement).disabled).toBe(true);
  });
});
