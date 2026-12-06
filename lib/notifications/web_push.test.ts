import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { criarBanco } from "@/tests/helpers/banco-em-memoria";

import * as webPush from "./web_push";
import { enviarPushAoUsuario, enviarPushAosAssinantes, type Assinante } from "./web_push";

const { sendNotification, warn, envFake } = vi.hoisted(() => ({
  sendNotification: vi.fn(),
  warn: vi.fn(),
  envFake: { VAPID_PRIVATE_KEY: "k", PUSH_ENDPOINT_HOSTS_EXTRA: "" },
}));

vi.mock("web-push", () => ({ default: { setVapidDetails: vi.fn(), sendNotification } }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn, info: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/env", () => ({ env: envFake }));
vi.mock("./vapid", () => ({
  vapidPronto: () => true,
  vapidPublica: () => "p",
  vapidSubject: () => "mailto:a@b.test",
}));

const PAYLOAD = { title: "t", body: "b", tag: "x", href: "/" };
const assinante = (id: string, endpoint: string, userId = "u-1"): Assinante => ({
  id,
  userId,
  endpoint,
  p256dh: "a",
  auth: "b",
});

/** Admin que só registra o `delete` (o que `enviarPushAosAssinantes` usa para limpar endpoint morto). */
const apagados: Array<{ id?: unknown; org?: unknown }> = [];
const adminQueApaga = () => ({
  from: () => ({
    delete: () => {
      const f: { id?: unknown; org?: unknown } = {};
      apagados.push(f);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cadeia: any = {
        eq: (coluna: string, valor: unknown) => {
          if (coluna === "id") f.id = valor;
          if (coluna === "organization_id") f.org = valor;
          return cadeia;
        },
        then: (r: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(r),
      };
      return cadeia;
    },
  }),
});

beforeEach(() => {
  sendNotification.mockReset().mockResolvedValue({});
  warn.mockReset();
  apagados.length = 0;
  envFake.PUSH_ENDPOINT_HOSTS_EXTRA = "";
});

describe("envio de push confere o destino gravado (CA-9, #165 preservado)", () => {
  it("não requisita linha fora da lista, não a apaga, e envia as válidas", async () => {
    const valida = "https://fcm.googleapis.com/fcm/send/ok";
    const r = await enviarPushAosAssinantes(
      "org-1",
      [assinante("s0", "https://10.0.0.5:8443/segredo?token=abc"), assinante("s1", valida)],
      PAYLOAD,
      adminQueApaga() as never,
    );

    expect(sendNotification).toHaveBeenCalledTimes(1);
    expect(sendNotification.mock.calls[0]![0].endpoint).toBe(valida);
    expect(r).toEqual({ sent: 1, gone: 0 });
    expect(apagados).toEqual([]);
    expect(warn).toHaveBeenCalledWith("web_push_endpoint_recusado", {
      host: "10.0.0.5",
      organizationId: "org-1",
      subscriptionId: "s0",
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("segredo");
  });

  it("um host escrito em PUSH_ENDPOINT_HOSTS_EXTRA É requisitado (o receiver do e2e)", async () => {
    envFake.PUSH_ENDPOINT_HOSTS_EXTRA = "127.0.0.1:8443";
    const r = await enviarPushAosAssinantes(
      "org-1",
      [assinante("s0", "https://127.0.0.1:8443/push/abc")],
      PAYLOAD,
      adminQueApaga() as never,
    );
    expect(sendNotification).toHaveBeenCalledTimes(1);
    expect(r).toEqual({ sent: 1, gone: 0 });
  });
});

describe("enviarPushAosAssinantes", () => {
  it("lista vazia não requisita nada", async () => {
    expect(await enviarPushAosAssinantes("org-1", [], PAYLOAD, adminQueApaga() as never)).toEqual({ sent: 0, gone: 0 });
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("endpoint que o serviço diz que acabou (410) é apagado, com o id E a organização", async () => {
    sendNotification.mockRejectedValue({ statusCode: 410 });
    const r = await enviarPushAosAssinantes(
      "org-1",
      [assinante("s9", "https://fcm.googleapis.com/fcm/send/x")],
      PAYLOAD,
      adminQueApaga() as never,
    );
    expect(r).toEqual({ sent: 0, gone: 1 });
    expect(apagados.at(-1)).toEqual({ id: "s9", org: "org-1" });
  });

  it("nenhuma função exportada aceita SÓ a organização (anti-retorno do envio à organização inteira)", () => {
    expect(Object.keys(webPush)).not.toContain("enviarPushDaOrg");
    const fonte = readFileSync(join(process.cwd(), "lib", "notifications", "web_push.ts"), "utf8");
    expect(fonte).not.toMatch(/export\s+(async\s+)?function\s+enviarPushDaOrg/);
  });
});

describe("enviarPushAoUsuario confere que o membro está ATIVO (CA-8, RF-3)", () => {
  const subs = [
    { id: "s-ana", organization_id: "org-1", user_id: "u-ana", endpoint: "https://fcm.googleapis.com/fcm/send/ana", p256dh: "a", auth: "b" },
    { id: "s-rev", organization_id: "org-1", user_id: "u-rev", endpoint: "https://fcm.googleapis.com/fcm/send/rev", p256dh: "a", auth: "b" },
    { id: "s-fan", organization_id: "org-1", user_id: "u-fan", endpoint: "https://fcm.googleapis.com/fcm/send/fan", p256dh: "a", auth: "b" },
  ];
  const membros = [
    { organization_id: "org-1", user_id: "u-ana", role: "agent", revoked_at: null },
    { organization_id: "org-1", user_id: "u-rev", role: "agent", revoked_at: "2026-11-01T00:00:00Z" },
  ];
  const banco = (erros: Record<string, string> = {}) =>
    criarBanco({ push_subscriptions: subs, user_organizations: membros }, erros);

  it("membro ativo recebe, uma vez", async () => {
    const r = await enviarPushAoUsuario("org-1", "u-ana", PAYLOAD, banco() as never);
    expect(r.sent).toBe(1);
    expect(sendNotification.mock.calls[0]![0].endpoint).toContain("/ana");
  });

  it("membro REVOGADO não recebe, ainda que a inscrição continue no banco", async () => {
    const r = await enviarPushAoUsuario("org-1", "u-rev", PAYLOAD, banco() as never);
    expect(r).toEqual({ sent: 0, gone: 0 });
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("quem não é membro da organização não recebe", async () => {
    await enviarPushAoUsuario("org-1", "u-fan", PAYLOAD, banco() as never);
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("falha fechada: erro ao ler os membros não envia", async () => {
    await enviarPushAoUsuario("org-1", "u-ana", PAYLOAD, banco({ user_organizations: "fora do ar" }) as never);
    expect(sendNotification).not.toHaveBeenCalled();
  });
});
