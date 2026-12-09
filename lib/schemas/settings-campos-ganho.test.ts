import { describe, expect, it } from "vitest";

import { customFieldSchema } from "./settings";

describe("customFieldSchema — campos do ganho", () => {
  it("campo antigo, sem os campos novos, continua válido (retrocompat)", () => {
    expect(customFieldSchema.safeParse({ key: "endereco", label: "Endereço", type: "text", required: true }).success).toBe(true);
  });

  it("aceita required_on_won, placeholder e help", () => {
    const r = customFieldSchema.safeParse({
      key: "parcelas", label: "Parcelas", type: "textarea",
      required_on_won: true, placeholder: "15/01/2027 - 500,00 - PIX", help: "Uma por linha: data - valor - forma.",
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.required_on_won).toBe(true);
  });

  it("limita o tamanho dos textos de ajuda", () => {
    expect(customFieldSchema.safeParse({ key: "a", label: "A", type: "text", placeholder: "x".repeat(201) }).success).toBe(false);
    expect(customFieldSchema.safeParse({ key: "a", label: "A", type: "text", help: "x".repeat(501) }).success).toBe(false);
  });

  it("required_on_won tem de ser booleano", () => {
    expect(customFieldSchema.safeParse({ key: "a", label: "A", type: "text", required_on_won: "sim" }).success).toBe(false);
  });
});
