import { describe, expect, it, vi } from "vitest";

import { avisarCapacidadesAusentes } from "./inbound-turn";

const ORG = "11111111-1111-4111-8111-111111111111";
const CONVERSA = "22222222-2222-4222-8222-222222222222";

const logFalso = () => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() }) as never;

/**
 * T3.3b (CA-3): o aviso `capabilities_missing` grava a CONVERSA na coluna `conversation_id`, e o dedupe continua o que era
 * (um por organização enquanto houver um aberto: defeito SISTÊMICO, não por conversa).
 */
describe("avisarCapacidadesAusentes grava a conversa do aviso", () => {
  it("o insert nomeia `conversation_id` e passa a conversa (a mesma de `ref_id`)", async () => {
    const query = vi.fn(async () => ({ rows: [] }));
    await avisarCapacidadesAusentes({ query } as never, ORG, CONVERSA, "tool x indisponível", logFalso());

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toMatch(/insert into agent_inbox_items \([^)]*ref_id, conversation_id\)/);
    expect(params[0]).toBe(ORG);
    expect(params[3], "o 4º parâmetro é a conversa: alimenta ref_id E conversation_id").toBe(CONVERSA);
    expect(sql).toMatch(/\$4::uuid, \$4::uuid/);
  });

  it("o dedupe NÃO passou a olhar a conversa: segue 'um aberto por organização e kind'", async () => {
    const query = vi.fn(async () => ({ rows: [] }));
    await avisarCapacidadesAusentes({ query } as never, ORG, CONVERSA, "x", logFalso());
    const [sql] = query.mock.calls[0] as unknown as [string, unknown[]];
    const where = sql.slice(sql.indexOf("where not exists"));
    expect(where).toMatch(/organization_id = \$1 and kind = 'capabilities_missing' and status = 'open'/);
    expect(where).not.toMatch(/conversation_id|ref_id/);
  });

  it("falha do banco não derruba o turno (best-effort, como antes)", async () => {
    const log = logFalso();
    const query = vi.fn(async () => {
      throw new Error("banco fora");
    });
    await expect(avisarCapacidadesAusentes({ query } as never, ORG, CONVERSA, "x", log)).resolves.toBeUndefined();
  });
});
