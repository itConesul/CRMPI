/**
 * A regra B do dono (RF-15, #67, T5c-2): `agent` não passa conversa para outro departamento. Só `manager` e `admin`
 * transferem para quem é de FORA do setor da conversa. Os três casos de borda foram decididos em 2026-12-01:
 * conversa sem setor é livre; destino sem departamento nenhum está fora do setor; interruptor desligado, a regra não vale.
 */
import { describe, expect, it } from "vitest";

import type { Role } from "@/lib/auth/types";

import { decidirTransferenciaEntreSetores as decidir } from "./transferencia-entre-setores";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";

const base = {
  setorLigado: true,
  setorDaConversa: A as string | null,
  setoresDoDestino: [A] as readonly string[],
  papelDoDestino: "agent" as Role,
};

describe("agent, interruptor ligado, conversa COM setor", () => {
  it("destino do MESMO setor: pode", () => {
    expect(decidir({ ...base, papel: "agent" })).toEqual({ permitida: true });
  });
  it("destino em vários setores, um deles o da conversa: pode", () => {
    expect(decidir({ ...base, papel: "agent", setoresDoDestino: [B, A] })).toEqual({ permitida: true });
  });
  it("destino só de OUTRO setor: não pode", () => {
    expect(decidir({ ...base, papel: "agent", setoresDoDestino: [B] })).toEqual({ permitida: false, motivo: "fora_do_setor" });
  });
  it("destino SEM departamento nenhum: está fora do setor, não pode", () => {
    expect(decidir({ ...base, papel: "agent", setoresDoDestino: [] })).toEqual({ permitida: false, motivo: "fora_do_setor" });
  });
});

describe("os casos de borda decididos em 2026-12-01", () => {
  it("conversa SEM setor: o agent transfere livremente, para qualquer destino", () => {
    for (const setoresDoDestino of [[], [A], [B]]) {
      expect(decidir({ ...base, papel: "agent", setorDaConversa: null, setoresDoDestino })).toEqual({ permitida: true });
    }
  });
  it("interruptor de setor DESLIGADO: a regra não vale, nem entre setores diferentes", () => {
    expect(decidir({ ...base, papel: "agent", setorLigado: false, setoresDoDestino: [B] })).toEqual({ permitida: true });
    expect(decidir({ ...base, papel: "agent", setorLigado: false, setoresDoDestino: [] })).toEqual({ permitida: true });
  });
});

describe("manager e admin transferem para qualquer um", () => {
  it.each(["manager", "admin"] as const)("%s: pode, para outro setor e para quem não tem setor", (papel) => {
    expect(decidir({ ...base, papel, setoresDoDestino: [B] })).toEqual({ permitida: true });
    expect(decidir({ ...base, papel, setoresDoDestino: [] })).toEqual({ permitida: true });
  });
});

describe("destino gerente ou administrador recebe de qualquer setor (dono, 2026-12-02)", () => {
  it.each(["manager", "admin"] as const)("agent transfere para um %s que não é do setor", (papelDoDestino) => {
    expect(decidir({ ...base, papel: "agent", papelDoDestino, setoresDoDestino: [B] })).toEqual({ permitida: true });
    expect(decidir({ ...base, papel: "agent", papelDoDestino, setoresDoDestino: [] })).toEqual({ permitida: true });
  });
  it("papel desconhecido no DESTINO não ganha o passe", () => {
    for (const papelDoDestino of ["viewer", "ai_operator", "", undefined] as unknown as Role[]) {
      expect(decidir({ ...base, papel: "agent", papelDoDestino, setoresDoDestino: [B] }), String(papelDoDestino)).toEqual({
        permitida: false,
        motivo: "fora_do_setor",
      });
    }
  });
});

describe("falha fechada", () => {
  it("papel desconhecido ou ausente NÃO ganha o passe livre de manager: é tratado como agent", () => {
    for (const papel of ["viewer", "ai_operator", "", undefined, null] as unknown as Role[]) {
      expect(decidir({ ...base, papel, setoresDoDestino: [B] }), String(papel)).toEqual({ permitida: false, motivo: "fora_do_setor" });
    }
  });
});
