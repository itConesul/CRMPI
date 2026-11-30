import type { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PUT } from "./route";

const { upsert, warn } = vi.hoisted(() => ({
  upsert: vi.fn(async () => ({ error: null })),
  warn: vi.fn(),
}));

vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: async () => null }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () => ({
    ok: true,
    user: { id: "u1", idioma: "pt-BR" },
    org: { orgId: "org-1" },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: () => ({ upsert }) }),
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn, info: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/env", () => ({ env: { PUSH_ENDPOINT_HOSTS_EXTRA: "" } }));
vi.mock("@/lib/notifications/vapid", () => ({ vapidPronto: () => true, vapidPublica: () => "p" }));

const put = (endpoint: string) =>
  PUT(
    new Request("http://localhost/api/v1/notifications/push", {
      method: "PUT",
      body: JSON.stringify({ endpoint, keys: { p256dh: "a", auth: "b" } }),
    }) as unknown as NextRequest,
  );

beforeEach(() => {
  upsert.mockClear();
  warn.mockClear();
});

describe("PUT /notifications/push", () => {
  it("responde 422 e não grava destino que não é serviço de push", async () => {
    const res = await put("https://10.0.0.5:8443/segredo?token=abc");

    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("validation_failed");
    expect(upsert).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("web_push_endpoint_recusado", {
      host: "10.0.0.5",
      organizationId: "org-1",
      userId: "u1",
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("segredo");
  });

  it("grava o endereço normalizado de um serviço de push", async () => {
    const res = await put("https://FCM.googleapis.com:443/fcm/send/a");

    expect(res.status).toBe(200);
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: "https://fcm.googleapis.com/fcm/send/a" }),
      { onConflict: "endpoint" },
    );
  });
});
