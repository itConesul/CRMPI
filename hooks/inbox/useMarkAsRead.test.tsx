/**
 * CA-3 (#70): com o selo "Conversa de <titular>" na tela, o cliente não dispara `mark-read`.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const post = vi.fn(async (..._a: unknown[]) => ({ data: null }));
vi.mock("@/lib/api/client", () => ({ apiClient: { post: (...a: unknown[]) => post(...a) } }));

let papel = "manager";
vi.mock("@/hooks/auth/AuthProvider", () => ({
  useAuth: () => ({ user: { id: "eu" }, activeOrg: { orgId: "org-1", role: papel } }),
}));

import { useMarkAsRead } from "./useMarkAsRead";

function abrir(titular: string | null) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  renderHook(() => useMarkAsRead("cv-1", 3, titular), { wrapper });
}

beforeEach(() => {
  vi.useFakeTimers();
  post.mockClear();
  papel = "manager";
});
afterEach(() => vi.useRealTimers());

describe("useMarkAsRead", () => {
  it.each(["manager", "admin"])("%s na conversa de outro não marca como lida", async (p) => {
    papel = p;
    abrir("outra-pessoa");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(post).not.toHaveBeenCalled();
  });

  it.each([
    ["o titular", "manager", "eu"],
    ["o agent", "agent", "outra-pessoa"],
    ["conversa sem titular", "manager", null],
  ])("%s continua chamando (o servidor decide)", async (_n, p, titular) => {
    papel = p;
    abrir(titular);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(post).toHaveBeenCalledWith("/api/v1/conversations/cv-1/mark-read", {});
  });
});
