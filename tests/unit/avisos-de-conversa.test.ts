import { describe, expect, it } from "vitest";

import { POLITICAS_DE_AVISO } from "@/lib/ai/inbox-destino";
import { AVISOS_DE_CONVERSA, AVISOS_MISTOS } from "@/lib/inbox/aviso-de-conversa";

/**
 * CA-7 (T3.3b da #67): a lista de kinds que SEMPRE falam de uma conversa é conferida contra o único mapa kind → refs que já
 * existe, `POLITICAS_DE_AVISO`. Kind novo de conversa (uma política cujos `refs` são só `conversation`) que não entra em
 * `AVISOS_DE_CONVERSA` reprova aqui, e o gate de compilação do emissor passa a valer para ele.
 *
 * Os kinds que MISTURAM `conversation` com outra ref (`handoff`, `job_dead`) ficam numa lista de mistos, cada um com o motivo
 * escrito: não são omissão, são decisão. Lista que só encolhe de propósito (um misto novo exige justificar aqui).
 */
const refsDe = (kind: string): readonly string[] =>
  (POLITICAS_DE_AVISO as Record<string, { refs: readonly string[] }>)[kind]!.refs;

describe("avisos de conversa × política de avisos (CA-7)", () => {
  it("todo kind cujas refs são SÓ `conversation` está em AVISOS_DE_CONVERSA", () => {
    const soConversa = Object.keys(POLITICAS_DE_AVISO).filter((k) => {
      const refs = refsDe(k);
      return refs.length === 1 && refs[0] === "conversation";
    });
    expect(soConversa.length, "a varredura não achou nenhum: a política mudou de forma?").toBeGreaterThan(0);
    for (const k of soConversa) {
      expect(AVISOS_DE_CONVERSA as readonly string[], `${k} só aponta conversa e falta em AVISOS_DE_CONVERSA`).toContain(k);
    }
  });

  it("todo kind de AVISOS_DE_CONVERSA existe na política e aponta uma conversa", () => {
    for (const k of AVISOS_DE_CONVERSA) {
      expect(Object.keys(POLITICAS_DE_AVISO), `${k} não está em POLITICAS_DE_AVISO`).toContain(k);
      expect(refsDe(k), `${k} não aponta conversa na política`).toContain("conversation");
    }
  });

  it("todo kind que MISTURA `conversation` com outra ref está em AVISOS_MISTOS, e só eles", () => {
    const mistos = Object.keys(POLITICAS_DE_AVISO).filter((k) => {
      const refs = refsDe(k);
      return refs.includes("conversation") && refs.length > 1;
    });
    expect(mistos.sort()).toEqual(Object.keys(AVISOS_MISTOS).sort());
  });
});
