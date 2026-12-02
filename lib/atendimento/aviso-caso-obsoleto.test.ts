import { describe, expect, it, vi } from "vitest";

import { avisarRespostaDeCasoObsoleto } from "./aviso-caso-obsoleto";

const ORG = "11111111-1111-4111-8111-111111111111";
const CASO = "55555555-5555-4555-8555-555555555555";
const CONVERSA = "22222222-2222-4222-8222-222222222222";

/**
 * T3.3b (CA-3): o aviso de "resposta registrada; o atendimento mudou" é um `job_dead` (kind MISTO) que aponta uma CONVERSA.
 * Foi o emissor que o inventário da spec não tinha: a varredura de `tests/unit/avisos-de-conversa-emissores.test.ts` o achou.
 */
describe("avisarRespostaDeCasoObsoleto grava a conversa do aviso", () => {
  const dbCom = (casoExiste: boolean) => {
    const insercoes: Array<{ sql: string; params: unknown[] }> = [];
    const query = vi.fn(async (sql: string, params: unknown[] = []) => {
      if (/from agent_cases/i.test(sql)) return { rows: casoExiste ? [{ conversation_id: CONVERSA }] : [] };
      insercoes.push({ sql, params });
      return { rows: [{ id: "x" }] };
    });
    return { db: { query } as never, insercoes };
  };

  it("grava `conversation_id` E mantém `ref_kind='conversation'` e `ref_id` (o dedupe é por (kind, ref))", async () => {
    const { db, insercoes } = dbCom(true);
    await avisarRespostaDeCasoObsoleto(db, ORG, CASO);

    expect(insercoes).toHaveLength(1);
    const { sql, params } = insercoes[0]!;
    expect(sql).toMatch(/\(organization_id, kind, severity, title, body, ref_kind, ref_id, conversation_id\)/);
    expect(params[1]).toBe("job_dead");
    expect(params[5]).toBe("conversation");
    expect(params[6]).toBe(CONVERSA);
    expect(params[7], "a conversa do caso vai para a coluna").toBe(CONVERSA);
    expect(params[8], "o dedupe segue por (kind, ref)").toBe(true);
  });

  it("caso inexistente: não abre aviso nenhum (comportamento que já era)", async () => {
    const { db, insercoes } = dbCom(false);
    await avisarRespostaDeCasoObsoleto(db, ORG, CASO);
    expect(insercoes).toHaveLength(0);
  });
});
