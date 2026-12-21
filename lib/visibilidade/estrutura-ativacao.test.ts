import { describe, expect, it } from "vitest";

import { estruturaPronta, lerEstruturaFaltante } from "./estrutura-ativacao";

function cliente(tabelas: Record<string, unknown[]>) {
  return {
    from: (t: string) => ({ select: () => ({ eq: async () => ({ data: tabelas[t] ?? [], error: null }) }) }),
  } as never;
}

describe("estrutura exigida para ligar o acesso por unidade (D-4)", () => {
  it("acusa número sem departamento, número sem funil de entrada e departamento sem unidade; o completo passa", async () => {
    const e = await lerEstruturaFaltante(
      cliente({
        channel_sessions: [
          { id: "n1", display_name: "Comercial", phone_number: null, waha_session_name: "s1", department_id: null, entry_pipeline_id: "p" },
          { id: "n2", display_name: null, phone_number: "5511", waha_session_name: "s2", department_id: "d", entry_pipeline_id: null },
          { id: "n3", display_name: "Ok", phone_number: null, waha_session_name: "s3", department_id: "d", entry_pipeline_id: "p" },
        ],
        departments: [
          { id: "d", name: "Jurídico", unit_id: "u" },
          { id: "d2", name: "Financeiro", unit_id: null },
        ],
      }),
      "org",
    );
    expect(e.numeros_sem_departamento_ou_funil).toEqual([{ id: "n1", nome: "Comercial" }, { id: "n2", nome: "5511" }]);
    expect(e.departamentos_sem_unidade).toEqual([{ id: "d2", nome: "Financeiro" }]);
    expect(estruturaPronta(e)).toBe(false);
    expect(estruturaPronta({ numeros_sem_departamento_ou_funil: [], departamentos_sem_unidade: [] })).toBe(true);
  });

  it("falha de leitura lança (nunca libera por falta de dado)", async () => {
    const quebrado = { from: () => ({ select: () => ({ eq: async () => ({ data: null, error: { message: "x" } }) }) }) } as never;
    await expect(lerEstruturaFaltante(quebrado, "org")).rejects.toThrow();
  });
});
