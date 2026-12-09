/**
 * CA-5 e CA-9 (#70): o selo "Conversa de <titular>" só para `manager`+ em conversa de outra pessoa.
 * Ele é indicador: não liga nem desliga, e o texto não diz "espiando".
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";

import { ConversationHeader } from "@/components/inbox/ConversationHeader";

const { mutacao } = vi.hoisted(() => ({ mutacao: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock("@/hooks/inbox/useClaimConversation", () => ({ useClaimConversation: mutacao }));
vi.mock("@/hooks/inbox/useCloseConversation", () => ({
  useCloseConversation: mutacao,
  useReopenConversation: mutacao,
  useArchiveConversation: mutacao,
}));
vi.mock("@/hooks/inbox/useReleaseConversation", () => ({ useReleaseConversation: mutacao }));
vi.mock("@/hooks/inbox/useResumeAiAttendance", () => ({ useResumeAiAttendance: mutacao }));
vi.mock("@/hooks/inbox/usePauseAiAttendance", () => ({ usePauseAiAttendance: mutacao }));

let papel = "manager";
vi.mock("@/hooks/auth/AuthProvider", () => ({
  usePermission: () => true,
  useUser: () => ({ id: "eu" }),
  useActiveOrg: () => ({ orgId: "org-1", role: papel }),
  useAuth: () => ({ user: { id: "eu" }, activeOrg: { orgId: "org-1", role: papel } }),
}));

function header(titular: string | null) {
  const conversation = {
    id: "cv-1",
    organization_id: "org-1",
    contact_id: "ct-1",
    status: titular ? "claimed" : "open",
    assigned_to_user_id: titular,
    assigned_to_user_name: titular ? "Beto Souza" : null,
    assignee_kind: titular ? "user" : null,
    snooze_until: null,
    tags: [],
    contacts: { id: "ct-1", display_name: "Fulana", name: null, phone_number: "5511999" },
  } as unknown as ComponentProps<typeof ConversationHeader>["conversation"];
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ConversationHeader conversation={conversation} />
    </QueryClientProvider>,
  );
  return screen.queryByTestId("selo-conversa-de-outro");
}

describe("selo da conversa de outro titular", () => {
  it.each(["manager", "admin"])("CA-5: %s vê o selo com o nome do titular", (p) => {
    papel = p;
    const selo = header("outra-pessoa");
    expect(selo).toHaveTextContent("Conversa de Beto Souza");
    expect(selo?.textContent).not.toMatch(/espi/i);
    expect(selo?.closest("button")).toBeNull();
  });

  it.each([
    ["agent", "outra-pessoa"],
    ["viewer", "outra-pessoa"],
    ["manager", "eu"],
    ["manager", null],
  ])("CA-5/CA-9: sem selo para %s com titular %s", (p, titular) => {
    papel = p;
    expect(header(titular)).toBeNull();
  });
});
