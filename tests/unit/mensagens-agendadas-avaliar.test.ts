/**
 * A regra de aceitar um agendamento (#71, spec B). Cada caso nomeia o critério que prova.
 *
 *  - CA-21: instante passado, texto vazio ou com variável conhecida por preencher: recusado.
 *  - CA-29: fora da janela de envio do número: recusado com a próxima abertura.
 *  - CA-30: canal com janela de 24 h e última mensagem do cliente há 20 h — +5 h recusa, +3 h aceita.
 */
import { describe, expect, it } from "vitest";

import { PACING_DEFAULTS } from "@/lib/agent-engine/pacing/defaults";
import { avaliarAgendamento, type FatosDoAgendamento } from "@/lib/mensagens-agendadas/avaliar";

const H = 3600_000;
// 2026-12-09 15:00 em Brasília (UTC-3) — dentro de 7h–22h.
const AGORA = new Date("2026-12-09T18:00:00.000Z");
const emHoras = (h: number) => new Date(AGORA.getTime() + h * H).toISOString();

function fatos(sobre: Partial<FatosDoAgendamento> = {}): FatosDoAgendamento {
  return {
    corpo: "Oi, tudo bem?",
    agendadaPara: emHoras(1),
    agora: AGORA,
    provider: "waha",
    ultimaEntradaEm: null,
    knobs: { ...PACING_DEFAULTS },
    ...sobre,
  };
}

describe("avaliarAgendamento", () => {
  it("CA-21: aceita texto válido no futuro, dentro da janela do número", () => {
    const r = avaliarAgendamento(fatos());
    expect(r.ok).toBe(true);
  });

  it("CA-21: recusa instante passado, igual a agora e data inválida", () => {
    for (const agendadaPara of [emHoras(-1), AGORA.toISOString(), "não é data"]) {
      expect(avaliarAgendamento(fatos({ agendadaPara }))).toMatchObject({ ok: false, codigo: "scheduled_for_invalid" });
    }
  });

  it("CA-21: recusa texto vazio ou só espaços", () => {
    expect(avaliarAgendamento(fatos({ corpo: "   " }))).toMatchObject({ ok: false, motivo: "texto_vazio" });
  });

  it("CA-21: recusa texto acima do limite da coluna", () => {
    expect(avaliarAgendamento(fatos({ corpo: "a".repeat(4097) }))).toMatchObject({ ok: false, motivo: "texto_longo" });
    expect(avaliarAgendamento(fatos({ corpo: "a".repeat(4096) })).ok).toBe(true);
  });

  it("CA-21: recusa variável conhecida por preencher e aceita a desconhecida", () => {
    expect(avaliarAgendamento(fatos({ corpo: "Oi {{primeiro_nome}}" }))).toMatchObject({
      ok: false,
      motivo: "variavel_por_preencher",
      variaveis: ["{{primeiro_nome}}"],
    });
    expect(avaliarAgendamento(fatos({ corpo: "Cupom {{codigo_x}}" })).ok).toBe(true);
  });

  it("CA-29: fora da janela do número recusa e sugere a próxima abertura (sem jitter)", () => {
    // 2026-12-10 01:00 Brasília = 04:00Z — antes das 7h.
    const r = avaliarAgendamento(fatos({ agendadaPara: "2026-12-10T04:00:00.000Z" }));
    expect(r).toMatchObject({ ok: false, codigo: "outside_send_window" });
    // abertura = 07:00 Brasília = 10:00Z do mesmo dia
    expect((r as { proximaAbertura: string }).proximaAbertura).toBe("2026-12-10T10:00:00.000Z");
  });

  it("CA-29: respeita o knob do número (janela e fuso configurados)", () => {
    const knobs = { ...PACING_DEFAULTS, windowStartHour: 9, windowEndHour: 12 };
    // 15h de Brasília: dentro do padrão, fora da janela 9–12.
    expect(avaliarAgendamento(fatos({ knobs })).ok).toBe(false);
  });

  describe("CA-30: janela de 24 h", () => {
    const restrito = { provider: "meta_cloud", ultimaEntradaEm: new Date(AGORA.getTime() - 20 * H).toISOString() };

    it("recusa para daqui a 5 h (passa das 24 h)", () => {
      // 20h + 5h = 25h. 15h Brasília + 5h = 20h: ainda dentro de 7–22, então só a janela de 24 h barra.
      expect(avaliarAgendamento(fatos({ ...restrito, agendadaPara: emHoras(5) }))).toMatchObject({
        ok: false,
        codigo: "outside_messaging_window",
      });
    });

    it("aceita para daqui a 3 h", () => {
      expect(avaliarAgendamento(fatos({ ...restrito, agendadaPara: emHoras(3) })).ok).toBe(true);
    });

    it("recusa quando a janela já fechou", () => {
      const fechada = { provider: "meta_cloud", ultimaEntradaEm: new Date(AGORA.getTime() - 30 * H).toISOString() };
      expect(avaliarAgendamento(fatos(fechada))).toMatchObject({ ok: false, codigo: "outside_messaging_window" });
    });

    it("canal sem restrição de janela agenda para qualquer dia", () => {
      const waha = { provider: "waha", ultimaEntradaEm: new Date(AGORA.getTime() - 90 * H).toISOString() };
      expect(avaliarAgendamento(fatos({ ...waha, agendadaPara: emHoras(48) })).ok).toBe(true);
    });
  });
});
