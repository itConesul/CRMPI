import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/**
 * Revisão do #271: o diálogo de acesso da pessoa preenchia as caixas UMA vez, com o que estivesse no cache, e ignorava o
 * refetch. Se o admin tinha mudado o acesso pela tela do funil, o diálogo mostrava o estado antigo e salvar desfazia a mudança.
 */
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("@/lib/api/client", () => ({
  apiClient: {
    put: vi.fn(),
    get: vi.fn(async (url: string) => {
      if (url === "/api/v1/pipelines") return { data: [{ id: "f1", name: "Vendas" }, { id: "f2", name: "Suporte" }] };
      if (url.endsWith("/pipelines")) return { data: { pipeline_ids: ["f1", "f2"] } }; // estado ATUAL no servidor
      return { data: [] };
    }),
  },
}));

import { MemberAccessDialog } from "@/components/team/MemberAccessDialog";
import type { TeamMember } from "@/hooks/team/useTeamMembers";

describe("MemberAccessDialog acompanha o refetch", () => {
  it("cache antigo (só f1) + servidor atual (f1 e f2): a caixa de f2 aparece marcada", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(["acesso", "funis-da-pessoa", "u1"], ["f1"]); // o que a abertura anterior deixou no cache
    const member = { user_id: "u1", role: "agent", full_name: "Ana", email: "a@x.test" } as unknown as TeamMember;
    render(
      <QueryClientProvider client={qc}>
        <MemberAccessDialog member={member} onClose={() => {}} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect((screen.getByLabelText("Suporte") as HTMLInputElement).checked).toBe(true));
    expect((screen.getByLabelText("Vendas") as HTMLInputElement).checked).toBe(true);
  });
});
