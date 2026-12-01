/**
 * CA-8 (spec #120): `lead.assigned`, `lead.won` e `lead.lost` para um membro REVOGADO (ou que nem é membro) geram ZERO
 * envios; para um ativo, UM. Passa pelo handler e pelo `enviarPushAoUsuario` REAIS: só o `web-push` é de mentira, e o que
 * se afirma é se `sendNotification` foi chamado. Um dublê de `enviarPushAoUsuario` aqui provaria o dublê.
 *
 * Um teste por evento, porque a sabotagem (tirar a conferência de `revoked_at`) tem de pegar os três.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { criarBanco, type BancoEmMemoria } from "@/tests/helpers/banco-em-memoria";

import { webPushInboundHandler } from "./push.handler";

const { sendNotification, estado } = vi.hoisted(() => ({
  sendNotification: vi.fn(),
  estado: { banco: null as unknown as BancoEmMemoria },
}));

vi.mock("web-push", () => ({ default: { setVapidDetails: vi.fn(), sendNotification } }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => estado.banco }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/env", () => ({ env: { VAPID_PRIVATE_KEY: "k", PUSH_ENDPOINT_HOSTS_EXTRA: "" } }));
vi.mock("./vapid", () => ({
  vapidPronto: () => true,
  vapidPublica: () => "p",
  vapidSubject: () => "mailto:a@b.test",
}));
vi.mock("@/lib/branding/saida", () => ({ marcaDaSaida: async () => ({ nome: "Marca" }) }));

const ORG = "org-1";
const LEAD = "lead-1";

function montar(donoRevogado: boolean, donoMembro = true) {
  estado.banco = criarBanco({
    crm_leads: [{ id: LEAD, organization_id: ORG, title: "Negócio", owner_user_id: "u-dono", pipeline_id: "p-1" }],
    user_organizations: donoMembro
      ? [{ organization_id: ORG, user_id: "u-dono", role: "agent", revoked_at: donoRevogado ? "2026-11-01T00:00:00Z" : null }]
      : [],
    push_subscriptions: [
      { id: "s-dono", organization_id: ORG, user_id: "u-dono", endpoint: "https://fcm.googleapis.com/fcm/send/dono", p256dh: "a", auth: "b" },
    ],
  });
}

const evento = (tipo: string, payload: Record<string, unknown> = {}) => ({
  id: "e1",
  organization_id: ORG,
  event_type: tipo,
  entity_kind: "lead",
  entity_id: LEAD,
  payload: { lead_id: LEAD, ...payload },
  metadata: {},
  consumed_by: [],
  attempts: 0,
});

const CASOS: Array<[string, Record<string, unknown>]> = [
  ["lead.assigned", { to_user_id: "u-dono" }],
  ["lead.won", {}],
  ["lead.lost", {}],
];

beforeEach(() => sendNotification.mockReset().mockResolvedValue({}));

describe.each(CASOS)("%s", (tipo, payload) => {
  it("membro ativo: UM envio", async () => {
    montar(false);
    await webPushInboundHandler.handle(evento(tipo, payload));
    expect(sendNotification).toHaveBeenCalledTimes(1);
  });

  it("membro REVOGADO: zero envios", async () => {
    montar(true);
    await webPushInboundHandler.handle(evento(tipo, payload));
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("ausente de user_organizations: zero envios", async () => {
    montar(false, false);
    await webPushInboundHandler.handle(evento(tipo, payload));
    expect(sendNotification).not.toHaveBeenCalled();
  });
});
