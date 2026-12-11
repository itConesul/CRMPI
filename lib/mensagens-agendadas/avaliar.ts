/**
 * A regra de aceitar (ou recusar) um agendamento (#71, spec B — RF-11, RF-17, RF-18). Pura: recebe os fatos já lidos.
 *
 * A rota só LÊ (conversa, canal, knobs do número) e pergunta aqui. O disparador não usa este arquivo para a janela de
 * 24 h — ele reconfere no momento do envio (RF-14), que é quando ela vale de verdade.
 */
import { janelaDeEnvioAberta, proximaAberturaDaJanela } from "@/lib/agent-engine/pacing/engine";
import type { PacingKnobs } from "@/lib/agent-engine/pacing/defaults";
import { estadoDaJanela } from "@/lib/channels/janela";
import { variaveisPorPreencher } from "@/lib/inbox/template-vars";

import { LIMITE_DO_TEXTO } from "./vocabulario";

export type RecusaDeAgendamento =
  | { codigo: "validation_failed"; motivo: "texto_vazio" | "texto_longo" | "variavel_por_preencher"; variaveis?: string[] }
  | { codigo: "scheduled_for_invalid" }
  | { codigo: "outside_send_window"; proximaAbertura: string }
  | { codigo: "outside_messaging_window" };

export type ResultadoDoAgendamento = { ok: true; corpo: string; instante: Date } | ({ ok: false } & RecusaDeAgendamento);

export interface FatosDoAgendamento {
  corpo: string;
  /** ISO-8601 como chegou. */
  agendadaPara: string;
  agora: Date;
  /** `channel_sessions.provider` da conversa; nulo = sem regra de janela. */
  provider: string | null | undefined;
  ultimaEntradaEm: string | null;
  knobs: PacingKnobs;
}

export function avaliarAgendamento(f: FatosDoAgendamento): ResultadoDoAgendamento {
  const corpo = f.corpo.trim();
  if (corpo.length === 0) return { ok: false, codigo: "validation_failed", motivo: "texto_vazio" };
  if (corpo.length > LIMITE_DO_TEXTO) return { ok: false, codigo: "validation_failed", motivo: "texto_longo" };

  // Variável conhecida ainda escrita ({{nome}}): o cliente receberia o literal. Quem preenche é a tela.
  const sobrando = variaveisPorPreencher(corpo);
  if (sobrando.length > 0) {
    return { ok: false, codigo: "validation_failed", motivo: "variavel_por_preencher", variaveis: sobrando };
  }

  const instante = new Date(f.agendadaPara);
  if (Number.isNaN(instante.getTime()) || instante.getTime() <= f.agora.getTime()) {
    return { ok: false, codigo: "scheduled_for_invalid" };
  }

  // RF-17: a janela de envio do NÚMERO. Sem jitter na sugestão: a pessoa vai escolher uma hora, e hora com
  // segundos aleatórios é ruído.
  if (!janelaDeEnvioAberta(instante, f.knobs)) {
    return {
      ok: false,
      codigo: "outside_send_window",
      proximaAbertura: proximaAberturaDaJanela(instante, f.knobs, () => 0).toISOString(),
    };
  }

  // RF-18: não se agenda para depois de a janela de 24 h fechar. Já fechada = nenhum instante futuro serve.
  const janela = estadoDaJanela(f.provider, f.ultimaEntradaEm, f.agora);
  if (janela.tipo === "fechada") return { ok: false, codigo: "outside_messaging_window" };
  if (janela.tipo === "aberta" && instante.getTime() >= f.agora.getTime() + janela.restanteMs) {
    return { ok: false, codigo: "outside_messaging_window" };
  }

  return { ok: true, corpo, instante };
}
