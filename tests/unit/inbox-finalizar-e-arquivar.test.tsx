/**
 * Finalizar, reabrir e arquivar no cabeçalho (PRD-06, #72; `docs/specs/sdd/72-ciclo-de-vida-e-etiquetas/`).
 *
 * Os hooks das três ações são os REAIS: o que se mede é o pedido que sai e o cache que é invalidado.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ConversationHeader } from "@/components/inbox/ConversationHeader";

const { api, mutacao } = vi.hoisted(() => ({
  api: { post: vi.fn(async () => ({ data: {} })), patch: vi.fn(async () => ({ data: {} })), get: vi.fn() },
  mutacao: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/lib/api/client", () => ({ apiClient: api }));
vi.mock("@/hooks/inbox/useClaimConversation", () => ({ useClaimConversation: mutacao }));
vi.mock("@/hooks/inbox/useReleaseConversation", () => ({ useReleaseConversation: mutacao }));
vi.mock("@/hooks/inbox/useResumeAiAttendance", () => ({ useResumeAiAttendance: mutacao }));
vi.mock("@/hooks/inbox/usePauseAiAttendance", () => ({ usePauseAiAttendance: mutacao }));
vi.mock("@/hooks/ai/useAutomaticoAtivo", () => ({ useAutomaticoAtivo: () => ({ data: false }) }));
vi.mock("@/hooks/expediente/useExpediente", () => ({
  useExpedienteBarra: () => ({ barrado: false, data: undefined, isLoading: false }),
}));
vi.mock("@/components/inbox/SnoozeButton", () => ({ SnoozeButton: () => null }));
vi.mock("@/components/inbox/ReassignDialog", () => ({ ReassignDialog: () => null }));

let papel = "agent";
vi.mock("@/hooks/auth/AuthProvider", () => ({
  useAuth: () => ({ user: { id: "eu" }, activeOrg: { orgId: "org-1", role: papel } }),
}));

function abrir(status: string) {
  const conversation = {
    id: "cv-1",
    organization_id: "org-1",
    contact_id: "ct-1",
    status,
    service_revision: 7,
    assigned_to_user_id: "eu",
    assigned_to_user_name: "Eu",
    assignee_kind: "user",
    snooze_until: null,
    tags: [],
    contacts: { id: "ct-1", display_name: "Fulana", name: null, phone_number: "5511999" },
  } as unknown as ComponentProps<typeof ConversationHeader>["conversation"];
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const invalidar = vi.spyOn(qc, "invalidateQueries");
  render(
    <QueryClientProvider client={qc}>
      <ConversationHeader conversation={conversation} />
    </QueryClientProvider>,
  );
  return () => invalidar.mock.calls.map((chamada) => (chamada[0]?.queryKey as string[] | undefined)?.[0]);
}

const arquivar = () => screen.queryByRole("button", { name: "Arquivar" });

beforeEach(() => {
  papel = "agent";
  api.post.mockClear();
  api.patch.mockClear();
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Arquivar", () => {
  it.each([
    ["agent", "closed"],
    ["manager", "resolved"],
    ["admin", "closed"],
  ])("CA-05: %s arquiva conversa %s, com a revisão esperada", async (p, status) => {
    papel = p;
    abrir(status);
    fireEvent.click(screen.getByRole("button", { name: "Arquivar" }));
    expect(window.confirm).toHaveBeenCalledOnce();
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith("/api/v1/conversations/cv-1", {
        status: "archived",
        expected_revision: 7,
      }),
    );
  });

  it("CA-05: sem confirmar, nada é enviado", () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    abrir("closed");
    fireEvent.click(screen.getByRole("button", { name: "Arquivar" }));
    expect(api.patch).not.toHaveBeenCalled();
  });

  it.each(["open", "pending", "claimed", "ai_handling", "archived"])(
    "CA-05: conversa %s não tem o botão",
    (status) => {
      abrir(status);
      expect(arquivar()).toBeNull();
    },
  );

  it("CA-05: viewer não tem o botão", () => {
    papel = "viewer";
    abrir("closed");
    expect(arquivar()).toBeNull();
  });
});

describe("lista e contadores na hora", () => {
  it.each([
    ["finalizar", "claimed", "Finalizar atendimento"],
    ["reabrir", "closed", "Reabrir"],
    ["arquivar", "closed", "Arquivar"],
  ])("CA-07: %s invalida a lista e os contadores", async (_acao, status, botao) => {
    const invalidadas = abrir(status);
    fireEvent.click(screen.getByRole("button", { name: botao }));
    await waitFor(() =>
      expect(invalidadas()).toEqual(expect.arrayContaining(["conversations", "conversation-counts"])),
    );
  });
});
