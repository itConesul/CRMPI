import { beforeEach, describe, expect, it, vi } from "vitest";

import { enviarPushDaOrg } from "./web_push";

const { sendNotification, warn } = vi.hoisted(() => ({ sendNotification: vi.fn(), warn: vi.fn() }));

vi.mock("web-push", () => ({ default: { setVapidDetails: vi.fn(), sendNotification } }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn, info: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/env", () => ({
  env: { VAPID_PRIVATE_KEY: "k", PUSH_ENDPOINT_HOSTS_EXTRA: "" },
}));
vi.mock("./vapid", () => ({
  vapidPronto: () => true,
  vapidPublica: () => "p",
  vapidSubject: () => "mailto:a@b.test",
}));

const apagar = vi.fn(async () => ({ error: null }));
const adminCom = (endpoints: string[]) => ({
  from: () => ({
    select: () => ({
      eq: async () => ({
        data: endpoints.map((endpoint, i) => ({ id: `s${i}`, endpoint, p256dh: "a", auth: "b" })),
        error: null,
      }),
    }),
    delete: () => ({ eq: apagar }),
  }),
});

beforeEach(() => {
  sendNotification.mockReset().mockResolvedValue({});
  warn.mockReset();
  apagar.mockClear();
});

describe("envio de push confere o destino gravado", () => {
  it("não requisita linha fora da lista, não a apaga, e envia as válidas", async () => {
    const valida = "https://fcm.googleapis.com/fcm/send/ok";
    const r = await enviarPushDaOrg(
      "org-1",
      { title: "t", body: "b", tag: "x", href: "/" },
      adminCom(["https://10.0.0.5:8443/segredo?token=abc", valida]),
    );

    expect(sendNotification).toHaveBeenCalledTimes(1);
    expect(sendNotification.mock.calls[0]![0].endpoint).toBe(valida);
    expect(r).toEqual({ sent: 1, gone: 0 });
    expect(apagar).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("web_push_endpoint_recusado", {
      host: "10.0.0.5",
      organizationId: "org-1",
      subscriptionId: "s0",
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("segredo");
  });
});
