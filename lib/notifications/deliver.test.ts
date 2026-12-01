import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: vi.fn() }));
vi.mock("./emit", () => ({ emitNotification: vi.fn() }));

import { toast } from "sonner";
import { entregarAviso } from "./deliver";
import { emitNotification } from "./emit";
import { gravarCanal } from "./prefs";

describe("entregarAviso", () => {
  afterEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it("manda toast e push quando os dois canais estão ligados", () => {
    entregarAviso({
      category: "lead_assigned",
      kind: "lead_assigned",
      title: "Lead atribuído",
      body: "Carlos",
    });
    expect(toast).toHaveBeenCalledTimes(1);
    expect(emitNotification).toHaveBeenCalledTimes(1);
  });

  it("omite push quando o canal está desligado", () => {
    gravarCanal("lead_won", "push", false);
    entregarAviso({
      category: "lead_won",
      kind: "lead_won",
      title: "Lead ganho",
      body: "ok",
    });
    expect(toast).toHaveBeenCalledTimes(1);
    expect(emitNotification).not.toHaveBeenCalled();
  });

  it("com rótulo e href, o toast ganha a ação que abre o destino", () => {
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { assign } });
    try {
      entregarAviso({
        category: "mention",
        kind: "mention",
        title: "Você foi mencionado",
        body: "oi",
        href: "/app/inbox?id=c1",
        rotuloDoLink: "Abrir conversa",
      });
      const opcoes = vi.mocked(toast).mock.calls[0]![1] as unknown as {
        action: { label: string; onClick: () => void };
      };
      expect(opcoes.action.label).toBe("Abrir conversa");
      opcoes.action.onClick();
      expect(assign).toHaveBeenCalledWith("/app/inbox?id=c1");
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: original });
    }
  });

  it("sem rótulo, o toast segue sem ação", () => {
    entregarAviso({
      category: "lead_won",
      kind: "lead_won",
      title: "Lead ganho",
      body: "ok",
      href: "/app/kanban",
    });
    expect(vi.mocked(toast).mock.calls[0]![1]).not.toHaveProperty("action");
  });
});
