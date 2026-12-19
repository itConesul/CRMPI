import { expect, it, vi } from "vitest";

import { sendMessageHandler } from "@/app/api/v1/messages/_handler";

import { crmSendWhatsappMessage } from "./messages";

vi.mock("@/app/api/v1/messages/_handler", () => ({ sendMessageHandler: vi.fn() }));
vi.mock("../visibilidade-das-ferramentas", () => ({ garantirConversaNoAlcance: vi.fn() }));

it("reutiliza o recibo no retry do WhatsApp via MCP sem reenviar", async () => {
  let recibo: Record<string, unknown> | null = null;
  const maybeSingle = vi.fn(async () => ({ data: recibo, error: null as { code: string } | null }));
  const insert = vi.fn(async ({ response_body }: { response_body: Record<string, unknown> }) => {
    recibo = { response_body };
    return { error: null };
  });
  const query = { eq: vi.fn().mockReturnThis(), maybeSingle };
  const ctx = {
    organizationId: "38afe620-03b5-4d43-8d77-fe7f099535b2",
    requestId: "mcp-retry",
    supabase: { from: vi.fn(() => ({ select: vi.fn(() => query), insert })) },
  } as unknown as Parameters<typeof crmSendWhatsappMessage.handler>[1];
  const input = {
    conversation_id: "1efdc301-5c07-4f78-89e5-a059712406cc",
    type: "text" as const,
    body: "Olá",
    idempotency_key: "envio-retry",
  };
  vi.mocked(sendMessageHandler).mockResolvedValue({
    id: "mensagem-original",
    status: "sent",
    external_id: "externo-original",
    sent_at: "2026-12-18T12:00:00Z",
  } as Awaited<ReturnType<typeof sendMessageHandler>>);

  const primeira = await crmSendWhatsappMessage.handler(input, ctx);
  const esperado = {
    message_id: "mensagem-original",
    status: "sent",
    external_id: "externo-original",
    sent_at: "2026-12-18T12:00:00Z",
  };
  expect(primeira).toEqual(esperado);
  expect(await crmSendWhatsappMessage.handler(input, ctx)).toEqual({ ...esperado, deduplicated: true });
  expect(query.eq).toHaveBeenCalledWith("organization_id", ctx.organizationId);
  expect(query.eq).toHaveBeenCalledWith("endpoint", "mcp:crm_send_whatsapp_message");
  expect(query.eq).toHaveBeenCalledWith("key", input.idempotency_key);

  maybeSingle.mockResolvedValueOnce({ data: null, error: { code: "PGRST116" } });
  await expect(crmSendWhatsappMessage.handler(input, ctx)).rejects.toThrow("consultar o recibo");
  expect(insert).toHaveBeenCalledTimes(1);
  expect(sendMessageHandler).toHaveBeenCalledTimes(1);
});
