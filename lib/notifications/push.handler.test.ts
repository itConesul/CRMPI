import { beforeEach, describe, expect, it, vi } from "vitest";

import { webPushInboundHandler } from "./push.handler";

const { vapid, enviarPushAoUsuario, enviarPushAosAssinantes, destinatariosDeMensagem, podeReceberMencao, redirect } =
  vi.hoisted(() => ({
    vapid: { pronto: false },
    enviarPushAoUsuario: vi.fn(),
    enviarPushAosAssinantes: vi.fn(),
    destinatariosDeMensagem: vi.fn(),
    podeReceberMencao: vi.fn(),
    redirect: vi.fn(),
  }));

vi.mock("@/lib/notifications/vapid", () => ({
  vapidPronto: () => vapid.pronto,
}));
vi.mock("./web_push", () => ({ enviarPushAoUsuario, enviarPushAosAssinantes }));
vi.mock("./destinatarios", () => ({ destinatariosDeMensagem, podeReceberMencao }));
vi.mock("@/lib/branding/saida", () => ({ marcaDaSaida: async () => ({ nome: "Marca" }) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
    }),
  }),
}));
vi.mock("next/navigation", () => ({ redirect }));

beforeEach(() => {
  vapid.pronto = false;
  enviarPushAoUsuario.mockReset();
  enviarPushAosAssinantes.mockReset().mockResolvedValue({ sent: 0, gone: 0 });
  destinatariosDeMensagem.mockReset().mockResolvedValue([]);
  podeReceberMencao.mockReset().mockResolvedValue(true);
  redirect.mockReset();
});

describe("webPushInboundHandler", () => {
  it("pula quando VAPID não está configurado", async () => {
    const result = await webPushInboundHandler.handle({
      id: "e1",
      organization_id: "org",
      event_type: "message.received",
      entity_kind: "message",
      entity_id: "m1",
      payload: { conversation_id: "c1", body_preview: "oi", type: "text" },
      metadata: {},
      consumed_by: [],
      attempts: 0,
    });
    expect(result.status).toBe("skipped");
    expect(result.detail).toBe("vapid_ausente");
  });
});

// Spec #69, T5 / CA-10 (RF-6): o aviso de menção, ao ser clicado, abre a conversa citada.
// O `href` que o push monta tem de cair numa rota que EXISTE e que leva a `/app/inbox?id=<id>`.
// Este teste exercita a rota de verdade (a página do deep link), não só a presença do arquivo.
describe("push de user.mentioned — o href abre a conversa citada (CA-10)", () => {
  const ID_DA_CONVERSA = "11111111-2222-4333-8444-555555555555";

  function eventoDeMencao(payload: Record<string, unknown>) {
    return {
      id: "e2",
      organization_id: "org-1",
      event_type: "user.mentioned",
      entity_kind: "conversation_note",
      entity_id: "n1",
      payload,
      metadata: {},
      consumed_by: [],
      attempts: 0,
    };
  }

  it("monta o href com o id da conversa e o entrega ao destinatário da menção", async () => {
    vapid.pronto = true;
    enviarPushAoUsuario.mockResolvedValue({ sent: 1 });

    const result = await webPushInboundHandler.handle(
      eventoDeMencao({ to_user_id: "u-b", conversation_id: ID_DA_CONVERSA, body_preview: "oi @Beto" }),
    );

    expect(result.status).toBe("ok");
    expect(enviarPushAoUsuario).toHaveBeenCalledTimes(1);
    const [org, userId, payload] = enviarPushAoUsuario.mock.calls[0]!;
    expect(org).toBe("org-1");
    expect(userId).toBe("u-b");
    expect(payload).toMatchObject({ title: "Você foi mencionado", href: `/app/inbox/${ID_DA_CONVERSA}` });
  });

  it("o href resolve numa rota que existe e redireciona para /app/inbox?id=<id>", async () => {
    vapid.pronto = true;
    enviarPushAoUsuario.mockResolvedValue({ sent: 1 });
    await webPushInboundHandler.handle(
      eventoDeMencao({ to_user_id: "u-b", conversation_id: ID_DA_CONVERSA, body_preview: "oi" }),
    );
    const { href } = enviarPushAoUsuario.mock.calls[0]![2] as { href: string };

    // O segmento dinâmico da URL que o push entregou vira o `params.id` da página do deep link.
    const m = /^\/app\/inbox\/([^/?#]+)$/.exec(href);
    expect(m, `o href ${href} não tem a forma /app/inbox/<id>`).not.toBeNull();

    const { default: InboxDeepLink } = await import("@/app/app/inbox/[id]/page");
    await InboxDeepLink({ params: Promise.resolve({ id: m![1]! }) });

    expect(redirect).toHaveBeenCalledWith(`/app/inbox?id=${ID_DA_CONVERSA}`);
  });

  // MUDOU de propósito (spec #120, Q-4): este caso afirmava que a menção SEM conversation_id caía na caixa de entrada.
  // Sem a conversa não há como conferir quem a vê, então o push falha fechado: nada é enviado.
  it("sem conversation_id NÃO envia (falha fechada, Q-4)", async () => {
    vapid.pronto = true;
    enviarPushAoUsuario.mockResolvedValue({ sent: 1 });
    const result = await webPushInboundHandler.handle(eventoDeMencao({ to_user_id: "u-b", body_preview: "oi" }));
    expect(result).toMatchObject({ status: "skipped", detail: "sem_conversa" });
    expect(enviarPushAoUsuario).not.toHaveBeenCalled();
  });

  it("o destinatário que não pode receber (viewer, revogado) não recebe a menção (CA-2)", async () => {
    vapid.pronto = true;
    podeReceberMencao.mockResolvedValue(false);
    const result = await webPushInboundHandler.handle(
      eventoDeMencao({ to_user_id: "u-viewer", conversation_id: ID_DA_CONVERSA, body_preview: "oi" }),
    );
    expect(result).toMatchObject({ status: "skipped", detail: "destinatario_nao_recebe" });
    expect(enviarPushAoUsuario).not.toHaveBeenCalled();
    expect(podeReceberMencao).toHaveBeenCalledWith(expect.anything(), {
      organizationId: "org-1",
      conversationId: ID_DA_CONVERSA,
      toUserId: "u-viewer",
    });
  });

  it("sem destinatário não envia nada", async () => {
    vapid.pronto = true;
    const result = await webPushInboundHandler.handle(
      eventoDeMencao({ conversation_id: ID_DA_CONVERSA, body_preview: "oi" }),
    );
    expect(result).toMatchObject({ status: "skipped", detail: "sem_destinatario" });
    expect(enviarPushAoUsuario).not.toHaveBeenCalled();
  });
});

// Spec #120 (CA-1, CA-5, CA-7): o push de mensagem vai SÓ a quem `destinatariosDeMensagem` decidiu.
describe("push de message.received — só aos destinatários decididos", () => {
  const assinante = (id: string, userId: string) => ({ id, userId, endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, p256dh: "a", auth: "b" });
  const evento = (payload: Record<string, unknown>) => ({
    id: "e3",
    organization_id: "org-1",
    event_type: "message.received",
    entity_kind: "message",
    entity_id: "m1",
    payload,
    metadata: {},
    consumed_by: [],
    attempts: 0,
  });

  it("envia exatamente a lista decidida, com a organização, e nada além dela", async () => {
    vapid.pronto = true;
    const lista = [assinante("s1", "u-1"), assinante("s2", "u-2")];
    destinatariosDeMensagem.mockResolvedValue(lista);
    enviarPushAosAssinantes.mockResolvedValue({ sent: 2, gone: 0 });

    const r = await webPushInboundHandler.handle(evento({ conversation_id: "c1", body_preview: "oi", type: "text" }));

    expect(destinatariosDeMensagem).toHaveBeenCalledWith(expect.anything(), { organizationId: "org-1", conversationId: "c1" });
    expect(enviarPushAosAssinantes).toHaveBeenCalledTimes(1);
    const [org, enviados] = enviarPushAosAssinantes.mock.calls[0]!;
    expect(org).toBe("org-1");
    expect(enviados).toEqual(lista);
    expect(r).toMatchObject({ status: "ok", detail: "sent:2" });
  });

  it("o payload mantém as chaves de hoje (CA-7)", async () => {
    vapid.pronto = true;
    destinatariosDeMensagem.mockResolvedValue([assinante("s1", "u-1")]);
    await webPushInboundHandler.handle(evento({ conversation_id: "c1", body_preview: "x".repeat(300), type: "text" }));
    // O que importa é o que vai no fio: `icon` indefinido some do JSON.
    const payload = JSON.parse(JSON.stringify(enviarPushAosAssinantes.mock.calls[0]![2])) as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual(["body", "href", "tag", "title"].sort());
    expect(String(payload.body).length).toBeLessThanOrEqual(140);
  });

  it("ninguém para receber: não requisita nada", async () => {
    vapid.pronto = true;
    destinatariosDeMensagem.mockResolvedValue([]);
    const r = await webPushInboundHandler.handle(evento({ conversation_id: "c1", body_preview: "oi", type: "text" }));
    expect(enviarPushAosAssinantes).not.toHaveBeenCalled();
    expect(r).toMatchObject({ status: "skipped", detail: "sem_destinatarios" });
  });

  it("sem conversation_id não decide quem recebe: fecha (CA-5)", async () => {
    vapid.pronto = true;
    const r = await webPushInboundHandler.handle(evento({ body_preview: "oi", type: "text" }));
    expect(destinatariosDeMensagem).not.toHaveBeenCalled();
    expect(enviarPushAosAssinantes).not.toHaveBeenCalled();
    expect(r).toMatchObject({ status: "skipped", detail: "sem_conversa" });
  });
});
