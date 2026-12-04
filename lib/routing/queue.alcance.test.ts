/**
 * `getQueueStatus` conta a fila só do ALCANCE de quem pergunta, NA CONSULTA (#67, T3.6, T3): o tamanho e a espera média saem
 * da consulta já filtrada, não de uma fila inteira cortada depois.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ai/agents/org-tem-automatico", () => ({ orgTemAutomatico: async () => false }));
vi.mock("./eligibles", () => ({ loadEligibleAttendants: async () => [{ userId: "u1" }, { userId: "u2" }] }));

import { getQueueStatus } from "./queue";

const ORG = "22222222-2222-4222-8222-222222222222";
const AGORA = new Date("2026-12-04T12:00:00Z");
const FILTRO = "department_id.is.null,department_id.in.(aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa)";

function supabaseFalso(linhas: Array<{ last_inbound_at: string | null }>) {
  const chamadas: Array<[string, unknown[]]> = [];
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "or"]) {
    q[m] = (...args: unknown[]) => {
      chamadas.push([m, args]);
      return q;
    };
  }
  q.then = (resolve: (v: unknown) => void) => resolve({ data: linhas, error: null });
  return { supabase: { from: () => q } as never, chamadas };
}

describe("getQueueStatus: o alcance entra na consulta da fila", () => {
  it("com filtro: o `.or()` do alcance vai na consulta, e o tamanho e a espera saem do que ela devolve", async () => {
    const { supabase, chamadas } = supabaseFalso([{ last_inbound_at: "2026-12-04T11:59:00Z" }]);
    const r = await getQueueStatus(supabase, ORG, AGORA, FILTRO);
    expect(chamadas).toContainEqual(["or", [FILTRO]]);
    expect(r).toEqual({ queue_size: 1, avg_wait_seconds: 60, online_eligible_count: 2 });
  });

  it("sem filtro (`null` ou ausente), NADA é acrescentado: a fila é a de hoje", async () => {
    for (const args of [[], [null]] as const) {
      const { supabase, chamadas } = supabaseFalso([]);
      await getQueueStatus(supabase, ORG, AGORA, ...(args as [null?]));
      expect(chamadas.filter(([m]) => m === "or")).toEqual([]);
    }
  });

  it("o agregado de EQUIPE não é filtrado: atendentes elegíveis contam todos os setores (a carga precisa ser a real)", async () => {
    const { supabase } = supabaseFalso([]);
    expect((await getQueueStatus(supabase, ORG, AGORA, FILTRO)).online_eligible_count).toBe(2);
  });
});
