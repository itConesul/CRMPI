/**
 * `/api/v1/conversation-tags` (PRD-06 / #72, T4): o vocabulário e a cor das etiquetas.
 * CA-10 (cor fora da paleta é recusada), CA-11 (manager+ grava, as outras chaves de `settings` ficam, há auditoria,
 * agent e viewer recebem 403) e CA-12 (a lista continua sendo texto). Os mocks seguem `settings/expediente/route.test.ts`.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { canonicalConversationTagsSchema } from "@/lib/schemas/settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

import { GET, PUT } from "./route";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));

const ORG = "22222222-2222-4222-8222-222222222222";
const USER = "11111111-1111-4111-8111-111111111111";
const AZUL = "#1d4ed8";
const VERDE = "#15803d";

function liberar(role: "viewer" | "agent" | "manager" | "admin" = "manager") {
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: USER } as never,
    org: { orgId: ORG, name: "Org", role },
  });
}

function clienteComSettings(settings: unknown) {
  const gravado: { settings?: Record<string, unknown>; orgId?: string; chamadas: number } = { chamadas: 0 };
  const client = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { settings }, error: null }) }) }),
      update: (valores: { settings: Record<string, unknown> }) => ({
        eq: async (_col: string, id: string) => {
          gravado.settings = valores.settings;
          gravado.orgId = id;
          gravado.chamadas += 1;
          return { error: null };
        },
      }),
    }),
  };
  return { client: client as never, gravado };
}

const get = () => new NextRequest("http://localhost/api/v1/conversation-tags");
const put = (corpo: unknown) =>
  new NextRequest("http://localhost/api/v1/conversation-tags", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });

beforeEach(() => {
  vi.clearAllMocks();
  liberar();
});

describe("GET — a lista segue sendo texto; as cores vão em meta.colors", () => {
  it("devolve `data: string[]` e `meta.colors` só com cores da paleta", async () => {
    vi.mocked(createClient).mockResolvedValue(
      clienteComSettings({
        canonical_conversation_tags: ["urgente", "vip"],
        conversation_tag_colors: { urgente: AZUL, vip: "#ff00ff", lixo: 3 },
      }).client,
    );
    const res = await GET(get());
    const corpo = (await res.json()) as { data: string[]; meta: { colors: Record<string, string> } };
    expect(res.status).toBe(200);
    expect(corpo.data).toEqual(["urgente", "vip"]);
    expect(corpo.meta.colors).toEqual({ urgente: AZUL }); // "#ff00ff" não é da paleta; 3 não é texto
  });

  it("sem cores gravadas, `meta.colors` é vazio (quem instalou antes não precisa fazer nada)", async () => {
    vi.mocked(createClient).mockResolvedValue(clienteComSettings({ canonical_conversation_tags: ["vip"] }).client);
    const corpo = (await (await GET(get())).json()) as { meta: { colors: unknown } };
    expect(corpo.meta.colors).toEqual({});
  });

  it("o `viewer` ainda lê (o inbox pede as sugestões de todo usuário)", async () => {
    vi.mocked(createClient).mockResolvedValue(clienteComSettings({}).client);
    await GET(get());
    expect(vi.mocked(requireRole).mock.calls[0]![0]).toBe("viewer");
  });
});

describe("PUT — quem grava (CA-11)", () => {
  it("exige `manager`", async () => {
    const { client } = clienteComSettings({});
    vi.mocked(createAdminClient).mockReturnValue(client);
    await PUT(put({ tags: ["vip"], colors: {} }));
    expect(vi.mocked(requireRole).mock.calls[0]![0]).toBe("manager");
  });

  it.each(["agent", "viewer"] as const)("`%s` recebe 403 e nada é gravado", async () => {
    vi.mocked(requireRole).mockResolvedValue({ ok: false, response: new Response(null, { status: 403 }) as never });
    const { client, gravado } = clienteComSettings({});
    vi.mocked(createAdminClient).mockReturnValue(client);
    const res = await PUT(put({ tags: ["vip"], colors: {} }));
    expect(res.status).toBe(403);
    expect(gravado.chamadas).toBe(0);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });

  it("grava o vocabulário e as cores e PRESERVA as demais chaves de `settings` (RNF-02)", async () => {
    const { client, gravado } = clienteComSettings({
      routing: { mode: "round_robin" },
      business_hours: { timezone: "America/Sao_Paulo", windows: [] },
      branding: { name: "Marca" },
      canonical_conversation_tags: ["velha"],
    });
    vi.mocked(createAdminClient).mockReturnValue(client);
    const res = await PUT(put({ tags: ["urgente", "vip"], colors: { urgente: AZUL, vip: VERDE } }));
    expect(res.status).toBe(200);
    expect(gravado.orgId).toBe(ORG); // filtro por organização, resolvida do papel e não do corpo
    expect(gravado.settings).toEqual({
      routing: { mode: "round_robin" },
      business_hours: { timezone: "America/Sao_Paulo", windows: [] },
      branding: { name: "Marca" },
      canonical_conversation_tags: ["urgente", "vip"],
      conversation_tag_colors: { urgente: AZUL, vip: VERDE },
    });
  });

  it("audita `conversation.tag_vocabulary_changed` com o antes e o depois", async () => {
    const { client } = clienteComSettings({
      canonical_conversation_tags: ["velha"],
      conversation_tag_colors: { velha: AZUL },
    });
    vi.mocked(createAdminClient).mockReturnValue(client);
    await PUT(put({ tags: ["nova"], colors: { nova: VERDE } }));
    expect(vi.mocked(audit)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(audit).mock.calls[0]![0]).toMatchObject({
      action: "conversation.tag_vocabulary_changed",
      actorUserId: USER,
      organizationId: ORG,
      metadata: {
        previous: { tags: ["velha"], colors: { velha: AZUL } },
        new: { tags: ["nova"], colors: { nova: VERDE } },
      },
    });
  });
});

describe("PUT — o que é validado (CA-10, CA-12)", () => {
  it("cor fora da paleta é recusada com 422 e nada é gravado", async () => {
    const { client, gravado } = clienteComSettings({});
    vi.mocked(createAdminClient).mockReturnValue(client);
    const res = await PUT(put({ tags: ["vip"], colors: { vip: "#ffff00" } }));
    expect(res.status).toBe(422);
    expect(gravado.chamadas).toBe(0);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });

  it("a cor é aceita em maiúsculas e gravada normalizada", async () => {
    const { client, gravado } = clienteComSettings({});
    vi.mocked(createAdminClient).mockReturnValue(client);
    await PUT(put({ tags: ["vip"], colors: { vip: AZUL.toUpperCase() } }));
    expect((gravado.settings!.conversation_tag_colors as Record<string, string>).vip).toBe(AZUL);
  });

  it("a cor de etiqueta que NÃO está na lista é descartada, não recusada", async () => {
    const { client, gravado } = clienteComSettings({});
    vi.mocked(createAdminClient).mockReturnValue(client);
    const res = await PUT(put({ tags: ["vip"], colors: { vip: AZUL, fantasma: VERDE } }));
    expect(res.status).toBe(200);
    expect(gravado.settings!.conversation_tag_colors).toEqual({ vip: AZUL });
  });

  it("CA-12: depois de salvar cores, `canonical_conversation_tags` continua sendo uma lista de textos aceita pelo schema atual", async () => {
    const { client, gravado } = clienteComSettings({});
    vi.mocked(createAdminClient).mockReturnValue(client);
    await PUT(put({ tags: ["Urgente", " vip ", "vip"], colors: { urgente: AZUL } }));
    const gravada = gravado.settings!.canonical_conversation_tags;
    expect(Array.isArray(gravada)).toBe(true);
    expect((gravada as unknown[]).every((t) => typeof t === "string")).toBe(true);
    // O schema ANTIGO (o `.catch([])` que uma imagem anterior usa) lê a lista inteira, sem esvaziá-la.
    expect(canonicalConversationTagsSchema.parse(gravada)).toEqual(["urgente", "vip"]);
  });

  it("mais de 50 etiquetas é recusado", async () => {
    const { client } = clienteComSettings({});
    vi.mocked(createAdminClient).mockReturnValue(client);
    const tags = Array.from({ length: 51 }, (_, i) => `t${i}`);
    expect((await PUT(put({ tags, colors: {} }))).status).toBe(422);
  });

  it("campo desconhecido no corpo é recusado", async () => {
    const { client } = clienteComSettings({});
    vi.mocked(createAdminClient).mockReturnValue(client);
    expect((await PUT(put({ tags: [], colors: {}, organization_id: "outra" }))).status).toBe(422);
  });
});
