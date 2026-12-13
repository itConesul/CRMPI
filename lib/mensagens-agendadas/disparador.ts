/**
 * O disparador da mensagem agendada (#71, spec B — RF-12, RF-14 a RF-17).
 *
 * A REGRA mora aqui e fala com o banco e com o canal só por `Portas`: o teste dirige cada critério com um dublê, e a
 * implementação de produção (`portas.ts`) é a única que conhece Supabase.
 *
 * O que ele NUNCA faz: reenviar. "Envio em dobro é pior que não-envio" (`CLAUDE.md`) — toda saída que não é `sent`
 * é falha com aviso, e quem lê o aviso decide. O que ele faz de pesado é UM claim atômico por linha (`pending` →
 * `sending`), e é isso que torna duas rodadas simultâneas inofensivas (CA-27).
 */
import { estadoDaJanela } from "@/lib/channels/janela";

import { MOTIVO_AGENDADA, ENVIO_PRESO_APOS_MS, TOLERANCIA_DE_LEITURA_MS, type MotivoAgendada } from "./vocabulario";

export interface AgendadaVencida {
  id: string;
  organization_id: string;
  conversation_id: string;
  author_user_id: string | null;
  body: string | null;
  scheduled_for: string;
  created_at: string;
}

/** O que o disparador precisa saber da conversa NO MOMENTO do envio. */
export interface ConversaDoEnvio {
  contactBlocked: boolean;
  contactAnonymized: boolean;
  channelSessionId: string | null;
  /** `channel_sessions.provider`; nulo = sem regra de janela conhecida. */
  provider: string | null;
  channelArchived: boolean;
  lastInboundAt: string | null;
  assignedToUserId: string | null;
  departmentId: string | null;
}

export type DesfechoDoEnvio = { status: string; id: string | null };

export interface Portas {
  /** `sending` há mais que o prazo → `failed` (`send_timeout`). Devolve só as que ESTA chamada encerrou. */
  encerrarPresas(corte: Date, agora: Date): Promise<AgendadaVencida[]>;
  vencidas(agora: Date, limite: number): Promise<AgendadaVencida[]>;
  /** O claim: `pending` → `sending` condicional. `false` = outra rodada chegou primeiro. */
  reivindicar(id: string, agora: Date): Promise<boolean>;
  /** `sending` → `pending` (o claim volta). */
  devolver(id: string): Promise<void>;
  /** Fecha a linha, condicionada a ainda estar `sending`. `false` = já não estava. */
  encerrar(
    id: string,
    desfecho: { status: "sent" | "failed" | "cancelled"; motivo: MotivoAgendada | null; messageId: string | null },
    agora: Date,
  ): Promise<boolean>;
  /** `null` = a conversa não existe. Lança se a leitura falhar. */
  carregarConversa(organizationId: string, conversationId: string): Promise<ConversaDoEnvio | null>;
  /** O autor ainda é agent+ ativo E ainda vê a conversa? Lança se a leitura falhar. */
  autorAindaAtende(organizationId: string, autorId: string, conversa: ConversaDoEnvio): Promise<boolean>;
  /** `null` = a janela de envio do número está aberta; senão, o ISO da próxima abertura. */
  proximaAberturaDoNumero(organizationId: string, channelSessionId: string, agora: Date): Promise<string | null>;
  /** O envio, como o próprio autor. Pode lançar `ApiError`. */
  enviar(a: AgendadaVencida): Promise<DesfechoDoEnvio>;
  /** O aviso na Central, com a conversa. Nunca lança. */
  avisar(a: AgendadaVencida, motivo: MotivoAgendada): Promise<void>;
  /** A recusa foi pela janela de 24 h? (o handler de envio responde 422) */
  ehRecusaDeJanela(erro: unknown): boolean;
}

export interface ResultadoDaRodada {
  escaneadas: number;
  enviadas: number;
  falhas: number;
  canceladas: number;
  adiadas: number;
  presasEncerradas: number;
}

/** O que a rodada fez de VERDADE — é o que decide se ela audita (a rodada vazia não é mutação). */
export function houveEfeito(r: ResultadoDaRodada): boolean {
  return r.enviadas + r.falhas + r.canceladas + r.presasEncerradas > 0;
}

const TETO_POR_RODADA = 100;
const ENVIADO = new Set(["sent", "delivered", "read"]);

export async function dispararAgendadas(
  portas: Portas,
  agora: Date,
  log: (evento: string, dados: Record<string, unknown>) => void = () => {},
): Promise<ResultadoDaRodada> {
  const r: ResultadoDaRodada = { escaneadas: 0, enviadas: 0, falhas: 0, canceladas: 0, adiadas: 0, presasEncerradas: 0 };

  // 1. O que ficou `sending` e nunca teve desfecho: falha com aviso, sem reenviar.
  const presas = await portas.encerrarPresas(new Date(agora.getTime() - ENVIO_PRESO_APOS_MS), agora);
  for (const p of presas) {
    r.presasEncerradas++;
    await portas.avisar(p, MOTIVO_AGENDADA.envio_sem_confirmacao);
  }

  // 2. As vencidas.
  const vencidas = await portas.vencidas(agora, TETO_POR_RODADA);
  r.escaneadas = vencidas.length;

  for (const a of vencidas) {
    if (!(await portas.reivindicar(a.id, agora))) continue; // outra rodada já pegou

    const falha = async (motivo: MotivoAgendada, status: "failed" | "cancelled" = "failed") => {
      const fechou = await portas.encerrar(a.id, { status, motivo, messageId: null }, agora);
      if (!fechou) return; // já tinha desfecho: não anuncia o que não aconteceu
      if (status === "cancelled") r.canceladas++;
      else r.falhas++;
      await portas.avisar(a, motivo);
    };

    try {
      const conversa = await portas.carregarConversa(a.organization_id, a.conversation_id);
      if (!conversa) {
        // O FK cascade apaga a agendada junto da conversa, então isto é corrida rara: encerra sem aviso (sem conversa
        // a que ligar o aviso).
        await portas.encerrar(a.id, { status: "failed", motivo: MOTIVO_AGENDADA.conversa_sumiu, messageId: null }, agora);
        r.falhas++;
        continue;
      }

      // RF-17: atraso do disparador não empurra a mensagem para fora da janela do número — espera a abertura.
      if (conversa.channelSessionId) {
        const abertura = await portas.proximaAberturaDoNumero(a.organization_id, conversa.channelSessionId, agora);
        if (abertura) {
          await portas.devolver(a.id);
          r.adiadas++;
          continue;
        }
      }

      // RF-14, na ordem em que o motivo é mais definitivo.
      if (conversa.contactAnonymized) { await falha(MOTIVO_AGENDADA.contato_anonimizado, "cancelled"); continue; }
      if (conversa.contactBlocked) { await falha(MOTIVO_AGENDADA.contato_bloqueado); continue; }
      if (conversa.channelArchived) { await falha(MOTIVO_AGENDADA.canal_arquivado); continue; }
      // RF-15: o cliente escreveu depois do agendamento — a conversa mudou de assunto, e a pendente falaria sobre o
      // que ficou para trás.
      if (conversa.lastInboundAt && new Date(conversa.lastInboundAt).getTime() > new Date(a.created_at).getTime()) {
        await falha(MOTIVO_AGENDADA.cliente_respondeu, "cancelled");
        continue;
      }
      if (estadoDaJanela(conversa.provider, conversa.lastInboundAt, agora).tipo === "fechada") { await falha(MOTIVO_AGENDADA.janela_fechada); continue; }
      // CA-35: quem agendou ainda é agent+ ativo E ainda vê a conversa (ela pode ter sido transferida).
      if (!a.author_user_id || !(await portas.autorAindaAtende(a.organization_id, a.author_user_id, conversa))) {
        await falha(MOTIVO_AGENDADA.autor_sem_acesso);
        continue;
      }
    } catch (erro) {
      // Leitura falhou: NADA é enviado (não dá para provar que pode). Volta a `pending` para a próxima rodada; passada a
      // tolerância, falha com aviso em vez de insistir para sempre.
      log("scheduled_messages.leitura_falhou", { id: a.id, erro: erro instanceof Error ? erro.message : String(erro) });
      const atraso = agora.getTime() - new Date(a.scheduled_for).getTime();
      if (atraso > TOLERANCIA_DE_LEITURA_MS) await falha(MOTIVO_AGENDADA.leitura_indisponivel);
      else {
        await portas.devolver(a.id);
        r.adiadas++;
      }
      continue;
    }

    // 3. O envio. A partir daqui NÃO há retry: qualquer coisa diferente de "saiu" é falha.
    try {
      const desfecho = await portas.enviar(a);
      if (ENVIADO.has(desfecho.status)) {
        const fechou = await portas.encerrar(a.id, { status: "sent", motivo: null, messageId: desfecho.id }, agora);
        if (fechou) r.enviadas++;
      } else {
        // `queued`/`failed`: texto de pessoa em `queued` não tem quem o retome (design §1). Falha com aviso.
        await falha(MOTIVO_AGENDADA.envio_nao_saiu);
      }
    } catch (erro) {
      log("scheduled_messages.envio_falhou", { id: a.id, erro: erro instanceof Error ? erro.message : String(erro) });
      await falha(portas.ehRecusaDeJanela(erro) ? MOTIVO_AGENDADA.janela_fechada : MOTIVO_AGENDADA.envio_recusado);
    }
  }

  return r;
}
