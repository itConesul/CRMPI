import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiClient } from "@/lib/api/client";

import { HEARTBEAT_INTERVALO_MS, useHeartbeat } from "./useHeartbeat";

vi.mock("@/lib/api/client", () => ({ apiClient: { post: vi.fn() } }));

const post = vi.mocked(apiClient.post);

describe("useHeartbeat", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    post.mockReset();
    post.mockResolvedValue({ data: { renewed: true } });
  });
  afterEach(() => vi.useRealTimers());

  it("bate ao montar e a cada minuto — é o que impede o cron de pôr o atendente Offline", () => {
    renderHook(() => useHeartbeat(true));
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/api/v1/attendants/heartbeat", {});

    vi.advanceTimersByTime(HEARTBEAT_INTERVALO_MS * 3);
    expect(post).toHaveBeenCalledTimes(4);
  });

  it("a cadência cabe com folga no corte de 15min do cron", () => {
    expect(HEARTBEAT_INTERVALO_MS).toBeLessThanOrEqual(5 * 60_000);
  });

  it("inativo (papel viewer ou suporte): não bate nunca", () => {
    renderHook(() => useHeartbeat(false));
    vi.advanceTimersByTime(HEARTBEAT_INTERVALO_MS * 5);
    expect(post).not.toHaveBeenCalled();
  });

  it("desmontar para o relógio", () => {
    const { unmount } = renderHook(() => useHeartbeat(true));
    unmount();
    vi.advanceTimersByTime(HEARTBEAT_INTERVALO_MS * 5);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("falha de rede não explode nem para o relógio", async () => {
    post.mockRejectedValue(new Error("offline"));
    renderHook(() => useHeartbeat(true));
    await vi.advanceTimersByTimeAsync(HEARTBEAT_INTERVALO_MS * 2);
    expect(post).toHaveBeenCalledTimes(3);
  });
});
