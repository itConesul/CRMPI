/**
 * Abas do ciclo de vida do atendimento (PRD-06, #72; `docs/specs/sdd/72-ciclo-de-vida-e-etiquetas/`).
 *
 * O ponto que pede cuidado é "Em atendimento": o banco responde `humano` para TODA conversa com dono,
 * inclusive a finalizada. Sem `exclude_finished` a aba mostraria o que já acabou, e o contador também.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { InboxFilters, visibleInboxTabs, type InboxTab } from "@/components/inbox/InboxFilters";
import { parseFilterParam, tabToFilter } from "@/components/inbox/InboxLayout";
import { listConversationsQuerySchema } from "@/lib/schemas";

const banco: { conversas: Array<Record<string, unknown>> } = { conversas: [] };

/** Cliente falso que APLICA os filtros de contagem sobre as linhas, em vez de só anotá-los. */
function consultaDeContagem() {
  let linhas = banco.conversas;
  const q = {
    select: () => q,
    eq: (coluna: string, valor: unknown) => {
      linhas = linhas.filter((l) => l[coluna] === valor);
      return q;
    },
    in: (coluna: string, valores: readonly unknown[]) => {
      linhas = linhas.filter((l) => valores.includes(l[coluna]));
      return q;
    },
    not: (coluna: string, operador: string, lista: string) => {
      expect(operador).toBe("in");
      const fora = lista.replace(/[()]/g, "").split(",");
      linhas = linhas.filter((l) => !fora.includes(String(l[coluna])));
      return q;
    },
    then: (ok: (v: unknown) => unknown) => ok({ count: linhas.length, error: null }),
  };
  return q;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "eu" } }, error: null }) },
    from: () => consultaDeContagem(),
    // O RPC roda no banco; aqui só se prova a FIAÇÃO da rota (organização e conjunto da Fila
    // repassados, resposta lida). A conta em si é provada em tests/invariants/contadores-por-comando.test.ts.
    rpc: async (_nome: string, args: { p_org: string; p_comandos_fila: string[] }) => {
      const doOrg = banco.conversas.filter((l) => l.organization_id === args.p_org);
      const conta = (f: (l: Record<string, unknown>) => boolean) => doOrg.filter(f).length;
      return {
        data: {
          fila: conta((l) => args.p_comandos_fila.includes(String(l.comando_da_conversa))),
          automatico: conta((l) => l.comando_da_conversa === "automatico"),
          attending: conta((l) => l.comando_da_conversa === "humano" && !["closed", "archived"].includes(String(l.status))),
        },
        error: null,
      };
    },
  }),
}));
vi.mock("@/lib/auth/server", () => ({
  loadAuthUser: async () => ({ id: "eu", idioma: "pt-BR" }),
  resolveActiveOrg: async () => ({ orgId: "org-1" }),
}));
vi.mock("@/lib/ai/agents/org-tem-automatico", () => ({ orgTemAutomatico: async () => true }));

vi.mock("@/hooks/auth/AuthProvider", () => ({
  useAuth: () => ({ activeOrg: { orgId: "org-1", name: "Org", role: "manager", visibility_mode: "all" } }),
}));
vi.mock("@/hooks/channels/useChannelSessions", () => ({
  useChannelSessions: () => ({ data: [] }),
  channelLabel: () => "",
}));
vi.mock("@/hooks/inbox/useConversationTags", () => ({ useConversationTagVocabulary: () => ({ data: [] }) }));
vi.mock("@/hooks/inbox/useConversationCounts", () => ({
  useConversationCounts: () => ({ data: { unassigned: 1, mine: 1, all: 9, attending: 4 } }),
}));

afterEach(cleanup);

const abrir = (tab: InboxTab) =>
  render(<InboxFilters value={{ tab, search: "", onlyUnread: false }} onChange={() => {}} />);

describe("Em atendimento", () => {
  it("CA-01: pede quem tem pessoa no comando, sem as finalizadas", () => {
    expect(tabToFilter("attending")).toEqual({ comando: ["humano"], exclude_finished: true });
    expect(parseFilterParam("attending")).toBe("attending");
    expect(listConversationsQuerySchema.safeParse({ comando: "humano", exclude_finished: true }).success).toBe(true);
  });

  it("CA-01: aparece também para o agente com visão restrita (o banco limita o que ele vê)", () => {
    expect(visibleInboxTabs("agent", "own")).toContain("attending");
  });

  it("CA-02: o contador conta só as com dono e não finalizadas, da organização ativa", async () => {
    const linha = (status: string, comando: string, org = "org-1") => ({
      organization_id: org,
      status,
      comando_da_conversa: comando,
    });
    banco.conversas = [
      linha("claimed", "humano"),
      linha("open", "humano"),
      linha("closed", "humano"),
      linha("archived", "humano"),
      linha("open", "aguardando"),
      linha("open", "automatico"),
      linha("claimed", "humano", "org-2"),
    ];
    const { GET } = await import("@/app/api/v1/conversations/counts/route");
    const corpo = (await (await GET()).json()) as { data: { attending?: number } };
    expect(corpo.data.attending).toBe(2);
  });

  it("CA-02: a aba mostra o contador", () => {
    abrir("attending");
    expect(screen.getByRole("tab", { name: /Em atendimento\s*4/ })).toBeInTheDocument();
  });
});

describe("Finalizadas e Arquivadas", () => {
  it("CA-03: ?filter=closed abre Finalizadas e pede closed e resolved", () => {
    expect(parseFilterParam("closed")).toBe("closed");
    expect(tabToFilter("closed")).toEqual({ status: ["closed", "resolved"] });
    abrir("closed");
    expect(screen.getByRole("tab", { name: "Finalizadas" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tab", { name: "Fechadas" })).not.toBeInTheDocument();
    expect(listConversationsQuerySchema.safeParse({ status: "closed,resolved" }).success).toBe(true);
  });

  it("CA-04: Arquivadas pede o status archived", () => {
    expect(tabToFilter("archived")).toEqual({ status: "archived" });
    expect(parseFilterParam("archived")).toBe("archived");
    abrir("archived");
    expect(screen.getByRole("tab", { name: "Arquivadas" })).toHaveAttribute("aria-selected", "true");
  });

  it("as sete abas, na ordem da spec", () => {
    expect(visibleInboxTabs("manager", "all")).toEqual([
      "unassigned",
      "mine",
      "attending",
      "all",
      "closed",
      "archived",
      "ai",
    ]);
  });
});
