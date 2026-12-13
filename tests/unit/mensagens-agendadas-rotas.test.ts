/**
 * As rotas da mensagem agendada (#71, spec B).
 *
 *  - CA-21: o POST cria `pending` pelo cliente ADMIN (o papel autenticado não escreve na tabela), com a
 *    organização do cookie; recusa passado, vazio, variável por preencher e contato anonimizado sem gravar nada.
 *  - CA-24: o DELETE cancela; uma que o disparador já pegou responde 409.
 *  - CA-33: criar e cancelar auditam (sem o texto); a recusa e o 409 não auditam.
 *  - RNF-11: conversa que a RLS esconde é 404 e não grava.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PACING_DEFAULTS } from "@/lib/agent-engine/pacing/defaults";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/automation/janela-do-canal", () => ({ knobsDoCanal: vi.fn(async () => ({ ...PACING_DEFAULTS })) }));

import { POST, GET } from "@/app/api/v1/conversations/[id]/scheduled-messages/route";
import { DELETE } from "@/app/api/v1/conversations/[id]/scheduled-messages/[scheduledId]/route";

const ORG = "aaaaaaaa-0000-4000-8000-000000000001";
const USER = "aaaaaaaa-0000-4000-8000-000000000002";
const CONV = "aaaaaaaa-0000-4000-8000-000000000003";
const AGENDADA = "aaaaaaaa-0000-4000-8000-000000000004";

interface Chamada {
  tabela: string;
  op: string;
  valores?: unknown;
  filtros: Array<[string, unknown]>;
}

/** Dublê encadeável: registra o que foi pedido e devolve o resultado combinado por tabela. */
function banco(resultados: Record<string, { data?: unknown; error?: { message: string } | null }>) {
  const chamadas: Chamada[] = [];
  return {
    chamadas,
    client: {
      from(tabela: string) {
        const c: Chamada = { tabela, op: "select", filtros: [] };
        chamadas.push(c);
        const resultado = () => Promise.resolve({ data: resultados[tabela]?.data ?? null, error: resultados[tabela]?.error ?? null });
        const chain: Record<string, unknown> = {
          select: () => chain,
          insert: (v: unknown) => ((c.op = "insert"), (c.valores = v), chain),
          update: (v: unknown) => ((c.op = "update"), (c.valores = v), chain),
          eq: (k: string, v: unknown) => (c.filtros.push([k, v]), chain),
          order: () => chain,
          maybeSingle: resultado,
          single: resultado,
          then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => resultado().then(res, rej),
        };
        return chain;
      },
    },
  };
}

const AGORA = Date.now();
const emHoras = (h: number) => new Date(AGORA + h * 3600_000).toISOString();

/** Um horário futuro DENTRO da janela de 7h–22h de Brasília, para o teste não depender da hora em que roda. */
function horarioNaJanela(): string {
  const d = new Date(AGORA + 26 * 3600_000);
  // meio-dia em Brasília (UTC-3) = 15:00Z
  d.setUTCHours(15, 0, 0, 0);
  return d.toISOString();
}

const conversaVisivel = {
  id: CONV,
  last_inbound_at: null,
  channel_session_id: "s1",
  contacts: { is_anonymized: false },
  channel_sessions: { provider: "waha" },
};

const req = (corpo: unknown) =>
  new Request("http://local/x", { method: "POST", body: JSON.stringify(corpo) }) as never;
const ctx = { params: Promise.resolve({ id: CONV }) };
const ctxDel = { params: Promise.resolve({ id: CONV, scheduledId: AGENDADA }) };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireSupportWrite).mockResolvedValue(null);
  vi.mocked(requireRole).mockResolvedValue({ ok: true, user: { id: USER, idioma: "pt-BR" }, org: { orgId: ORG } } as never);
});

describe("POST scheduled-messages", () => {
  it("CA-21: cria pending pelo cliente admin, com a organização do cookie, e audita sem o texto (CA-33)", async () => {
    const sessao = banco({ conversations: { data: conversaVisivel } });
    const admin = banco({ scheduled_messages: { data: { id: AGENDADA, scheduled_for: horarioNaJanela(), body: "Oi" } } });
    vi.mocked(createClient).mockResolvedValue(sessao.client as never);
    vi.mocked(createAdminClient).mockReturnValue(admin.client as never);

    const res = await POST(req({ body: "  Oi, tudo bem?  ", scheduled_for: horarioNaJanela(), organization_id: "forjada" }), ctx);

    expect(res.status).toBe(201);
    const insercao = admin.chamadas.find((c) => c.op === "insert")!;
    expect(insercao.tabela).toBe("scheduled_messages");
    expect(insercao.valores).toMatchObject({ organization_id: ORG, conversation_id: CONV, author_user_id: USER, body: "Oi, tudo bem?" });
    expect(insercao.valores).not.toHaveProperty("status"); // nasce `pending` pelo default do banco
    // a leitura da conversa passou pelo cliente de SESSÃO (RLS), nunca pelo admin
    expect(sessao.chamadas[0]).toMatchObject({ tabela: "conversations" });
    expect(admin.chamadas.some((c) => c.tabela === "conversations")).toBe(false);
    const auditado = vi.mocked(audit).mock.calls[0]![0];
    expect(auditado).toMatchObject({ action: "scheduled_message.created", organizationId: ORG, actorUserId: USER });
    expect(JSON.stringify(auditado)).not.toContain("Oi, tudo bem");
  });

  it.each([
    ["instante passado", { body: "Oi", scheduled_for: emHoras(-2) }, "scheduled_for_invalid"],
    ["texto vazio", { body: "   ", scheduled_for: horarioNaJanela() }, "validation_failed"],
    ["variável por preencher", { body: "Oi {{primeiro_nome}}", scheduled_for: horarioNaJanela() }, "validation_failed"],
  ])("CA-21: recusa %s, sem gravar nem auditar", async (_n, corpo, codigo) => {
    const sessao = banco({ conversations: { data: conversaVisivel } });
    const admin = banco({});
    vi.mocked(createClient).mockResolvedValue(sessao.client as never);
    vi.mocked(createAdminClient).mockReturnValue(admin.client as never);

    const res = await POST(req(corpo), ctx);
    const json = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(422);
    expect(json.error.code).toBe(codigo);
    expect(admin.chamadas.some((c) => c.op === "insert")).toBe(false);
    expect(audit).not.toHaveBeenCalled();
  });

  it("CA-29: fora da janela do número recusa e devolve a próxima abertura", async () => {
    const sessao = banco({ conversations: { data: conversaVisivel } });
    vi.mocked(createClient).mockResolvedValue(sessao.client as never);
    vi.mocked(createAdminClient).mockReturnValue(banco({}).client as never);
    const d = new Date(AGORA + 26 * 3600_000);
    d.setUTCHours(5, 0, 0, 0); // 02:00 em Brasília

    const res = await POST(req({ body: "Oi", scheduled_for: d.toISOString() }), ctx);
    const json = (await res.json()) as { error: { code: string; details: { next_opening: string } } };

    expect(res.status).toBe(422);
    expect(json.error.code).toBe("outside_send_window");
    expect(Number.isNaN(Date.parse(json.error.details.next_opening))).toBe(false);
  });

  it("recusa contato já anonimizado (o gatilho de anonimização só age uma vez)", async () => {
    const sessao = banco({ conversations: { data: { ...conversaVisivel, contacts: { is_anonymized: true } } } });
    const admin = banco({});
    vi.mocked(createClient).mockResolvedValue(sessao.client as never);
    vi.mocked(createAdminClient).mockReturnValue(admin.client as never);

    const res = await POST(req({ body: "Oi", scheduled_for: horarioNaJanela() }), ctx);

    expect(res.status).toBe(422);
    expect(admin.chamadas.some((c) => c.op === "insert")).toBe(false);
  });

  it("RNF-11: conversa que a RLS esconde é 404 e não grava nada", async () => {
    const sessao = banco({ conversations: { data: null } });
    const admin = banco({});
    vi.mocked(createClient).mockResolvedValue(sessao.client as never);
    vi.mocked(createAdminClient).mockReturnValue(admin.client as never);

    const res = await POST(req({ body: "Oi", scheduled_for: horarioNaJanela() }), ctx);

    expect(res.status).toBe(404);
    expect(admin.chamadas).toHaveLength(0);
    expect(audit).not.toHaveBeenCalled();
  });

  it("suporte (somente leitura) é barrado antes de ler o corpo", async () => {
    const { fail } = await import("@/lib/api/wrappers");
    vi.mocked(requireSupportWrite).mockResolvedValue(fail("forbidden", "Somente leitura.", 403));
    const r = req({ body: "Oi", scheduled_for: horarioNaJanela() });
    const leitura = vi.spyOn(r as unknown as Request, "json");

    expect((await POST(r, ctx)).status).toBe(403);
    expect(leitura).not.toHaveBeenCalled();
    expect(requireRole).not.toHaveBeenCalled();
  });

  it("corpo inválido é 422 de validação", async () => {
    vi.mocked(createClient).mockResolvedValue(banco({}).client as never);
    expect((await POST(req({ body: 7 }), ctx)).status).toBe(422);
  });
});

describe("GET scheduled-messages", () => {
  it("lê pelo cliente de SESSÃO (a policy filtra por visibilidade) só as pendentes da conversa", async () => {
    const sessao = banco({ scheduled_messages: { data: [{ id: AGENDADA }] } });
    vi.mocked(createClient).mockResolvedValue(sessao.client as never);

    const res = await GET(new Request("http://local/x") as never, ctx);

    expect(res.status).toBe(200);
    expect(sessao.chamadas[0]!.filtros).toEqual(
      expect.arrayContaining([["organization_id", ORG], ["conversation_id", CONV], ["status", "pending"]]),
    );
    expect(createAdminClient).not.toHaveBeenCalled();
  });
});

describe("DELETE scheduled-messages/[scheduledId]", () => {
  it("CA-24: cancela a pendente, condicionada a ainda estar pending, e audita", async () => {
    const sessao = banco({ scheduled_messages: { data: { id: AGENDADA } } });
    const admin = banco({ scheduled_messages: { data: { id: AGENDADA } } });
    vi.mocked(createClient).mockResolvedValue(sessao.client as never);
    vi.mocked(createAdminClient).mockReturnValue(admin.client as never);

    const res = await DELETE(new Request("http://local/x", { method: "DELETE" }) as never, ctxDel);

    expect(res.status).toBe(200);
    const upd = admin.chamadas.find((c) => c.op === "update")!;
    expect(upd.valores).toMatchObject({ status: "cancelled", outcome_reason: "cancelled_by_author" });
    expect(upd.filtros).toEqual(
      expect.arrayContaining([["status", "pending"], ["organization_id", ORG], ["conversation_id", CONV], ["id", AGENDADA]]),
    );
    expect(vi.mocked(audit).mock.calls[0]![0]).toMatchObject({ action: "scheduled_message.cancelled", organizationId: ORG });
  });

  it("CA-24: uma que o disparador já pegou responde 409 e não audita", async () => {
    const sessao = banco({ scheduled_messages: { data: { id: AGENDADA } } });
    // o claim condicional não devolve linha: já não está pending
    const admin = banco({ scheduled_messages: { data: null } });
    vi.mocked(createClient).mockResolvedValue(sessao.client as never);
    vi.mocked(createAdminClient).mockReturnValue(admin.client as never);

    const res = await DELETE(new Request("http://local/x", { method: "DELETE" }) as never, ctxDel);

    expect(res.status).toBe(409);
    expect(audit).not.toHaveBeenCalled();
  });

  it("RNF-11: agendada que a RLS esconde é 404 e não toca na tabela com o cliente admin", async () => {
    const sessao = banco({ scheduled_messages: { data: null } });
    const admin = banco({});
    vi.mocked(createClient).mockResolvedValue(sessao.client as never);
    vi.mocked(createAdminClient).mockReturnValue(admin.client as never);

    const res = await DELETE(new Request("http://local/x", { method: "DELETE" }) as never, ctxDel);

    expect(res.status).toBe(404);
    expect(admin.chamadas).toHaveLength(0);
  });
});
