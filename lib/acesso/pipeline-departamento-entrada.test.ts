import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import { ApiError } from "@/lib/api/types";

import { setPipelineDepartment } from "./vinculos";

/**
 * Revisão do #274, item 3: trocar o departamento de um funil que é a ENTRADA de um número esbarra na FK
 * `channel_sessions_entry_pipeline_fk` (23503). A rota respondia "Departamento não encontrado" (422); o certo é 409 dizendo
 * qual número usa o funil.
 */
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const ctx = { organizationId: "o", userId: "u", requestId: "r" };

function banco(numeros: Array<{ display_name: string | null; phone_number: string | null }>) {
  const from = (tabela: string) => {
    let op = "select";
    const api: Record<string, unknown> = {
      select: () => api,
      update: () => ((op = "update"), api),
      eq: () => api,
      is: () => api,
      maybeSingle: async () =>
        op === "update"
          ? { data: null, error: { code: "23503", message: "channel_sessions_entry_pipeline_fk" } }
          : { data: { department_id: "antigo" }, error: null },
      then: (ok: (v: unknown) => unknown) =>
        Promise.resolve({ data: tabela === "channel_sessions" ? numeros : [], error: null }).then(ok),
    };
    return api;
  };
  return { from } as unknown as SupabaseClient;
}

describe("setPipelineDepartment quando a FK de entrada recusa", () => {
  it("funil que é entrada de número: 409 pipeline_is_entry_of_channel com o nome do número", async () => {
    const erro = await setPipelineDepartment(banco([{ display_name: "WhatsApp Vendas", phone_number: null }]), ctx, "p", "d").catch((e) => e);
    expect(erro).toBeInstanceOf(ApiError);
    expect(erro.status).toBe(409);
    expect(erro.code).toBe("pipeline_is_entry_of_channel");
    expect(erro.details).toEqual({ numeros: ["WhatsApp Vendas"] });
  });

  it("sem número usando o funil, o 23503 continua sendo departamento inexistente (422)", async () => {
    const erro = await setPipelineDepartment(banco([]), ctx, "p", "d").catch((e) => e);
    expect(erro.status).toBe(422);
  });
});
