/**
 * O disparador da mensagem agendada (#71, spec B). Cada caso nomeia o critério que prova.
 *
 * O dublê de `Portas` guarda o ESTADO de cada linha e conta as chamadas ao canal — as asserções são sobre o efeito
 * (a linha terminou assim, o canal foi chamado N vezes, o aviso saiu), nunca sobre a existência de um método.
 */
import { describe, expect, it } from "vitest";

import {
  dispararAgendadas,
  houveEfeito,
  type AgendadaVencida,
  type ConversaDoEnvio,
  type DesfechoDoEnvio,
  type Portas,
} from "@/lib/mensagens-agendadas/disparador";
import { MOTIVO_AGENDADA } from "@/lib/mensagens-agendadas/vocabulario";

const MIN = 60_000;
const AGORA = new Date("2026-12-09T18:00:00.000Z");
const ha = (min: number) => new Date(AGORA.getTime() - min * MIN).toISOString();

type Linha = AgendadaVencida & {
  status: "pending" | "sending" | "sent" | "failed" | "cancelled";
  outcome_reason: string | null;
  message_id: string | null;
  claimed_at: string | null;
};

function agendada(sobre: Partial<Linha> = {}): Linha {
  return {
    id: "a1",
    organization_id: "o1",
    conversation_id: "c1",
    author_user_id: "u1",
    body: "Oi!",
    scheduled_for: ha(1),
    created_at: ha(120),
    status: "pending",
    outcome_reason: null,
    message_id: null,
    claimed_at: null,
    ...sobre,
  };
}

const conversaOk: ConversaDoEnvio = {
  contactBlocked: false,
  contactAnonymized: false,
  channelSessionId: "s1",
  provider: "waha",
  channelArchived: false,
  lastInboundAt: ha(600), // o cliente escreveu ANTES do agendamento
  assignedToUserId: null,
  departmentId: null,
};

interface Config {
  linhas: Linha[];
  conversa?: ConversaDoEnvio | null | Error;
  autorAtende?: boolean | Error;
  proximaAbertura?: string | null;
  envio?: DesfechoDoEnvio | Error | (() => Promise<DesfechoDoEnvio>);
}

function dubles(c: Config) {
  const efeitos = { envios: [] as string[], avisos: [] as Array<{ id: string; motivo: string }> };
  const porId = (id: string) => c.linhas.find((l) => l.id === id)!;
  const portas: Portas = {
    async encerrarPresas(corte, agora) {
      const presas = c.linhas.filter((l) => l.status === "sending" && l.claimed_at && l.claimed_at < corte.toISOString());
      for (const l of presas) Object.assign(l, { status: "failed", outcome_reason: "send_timeout", finished_at: agora });
      return presas;
    },
    async vencidas(agora, limite) {
      return c.linhas.filter((l) => l.status === "pending" && l.scheduled_for <= agora.toISOString()).slice(0, limite);
    },
    async reivindicar(id, agora) {
      const l = porId(id);
      if (l.status !== "pending") return false; // o claim é condicional: só um ganha
      Object.assign(l, { status: "sending", claimed_at: agora.toISOString() });
      return true;
    },
    async devolver(id) {
      const l = porId(id);
      if (l.status === "sending") Object.assign(l, { status: "pending", claimed_at: null });
    },
    async encerrar(id, d) {
      const l = porId(id);
      if (l.status !== "sending") return false;
      Object.assign(l, { status: d.status, outcome_reason: d.motivo, message_id: d.messageId });
      return true;
    },
    async carregarConversa() {
      if (c.conversa instanceof Error) throw c.conversa;
      return c.conversa === undefined ? conversaOk : c.conversa;
    },
    async autorAindaAtende() {
      if (c.autorAtende instanceof Error) throw c.autorAtende;
      return c.autorAtende ?? true;
    },
    async proximaAberturaDoNumero() {
      return c.proximaAbertura ?? null;
    },
    async enviar(a) {
      efeitos.envios.push(a.id);
      const e = c.envio ?? { status: "sent", id: "m1" };
      if (e instanceof Error) throw e;
      return typeof e === "function" ? e() : e;
    },
    async avisar(a, motivo) {
      efeitos.avisos.push({ id: a.id, motivo });
    },
    ehRecusaDeJanela: (e) => e instanceof Error && e.message === "janela",
  };
  return { portas, efeitos, porId };
}

describe("dispararAgendadas", () => {
  it("CA-23: envia a vencida como o autor e a linha vira sent ligada à mensagem", async () => {
    const { portas, efeitos, porId } = dubles({ linhas: [agendada()] });
    const r = await dispararAgendadas(portas, AGORA);
    expect(efeitos.envios).toEqual(["a1"]);
    expect(porId("a1")).toMatchObject({ status: "sent", message_id: "m1" });
    expect(r).toMatchObject({ escaneadas: 1, enviadas: 1, falhas: 0 });
    expect(efeitos.avisos).toEqual([]);
  });

  it("CA-23: não toca no que ainda não venceu", async () => {
    const { portas, efeitos, porId } = dubles({ linhas: [agendada({ scheduled_for: new Date(AGORA.getTime() + MIN).toISOString() })] });
    const r = await dispararAgendadas(portas, AGORA);
    expect(efeitos.envios).toEqual([]);
    expect(porId("a1").status).toBe("pending");
    expect(houveEfeito(r)).toBe(false);
  });

  describe("CA-25: o que impede o envio no momento (não há chamada ao canal, o motivo fica, há aviso)", () => {
    const casos: Array<[string, Partial<ConversaDoEnvio>, string, string]> = [
      ["contato bloqueado", { contactBlocked: true }, "failed", MOTIVO_AGENDADA.contato_bloqueado],
      ["contato anonimizado", { contactAnonymized: true }, "cancelled", MOTIVO_AGENDADA.contato_anonimizado],
      ["canal arquivado", { channelArchived: true }, "failed", MOTIVO_AGENDADA.canal_arquivado],
    ];
    it.each(casos)("%s", async (_n, sobre, status, motivo) => {
      const { portas, efeitos, porId } = dubles({ linhas: [agendada()], conversa: { ...conversaOk, ...sobre } });
      await dispararAgendadas(portas, AGORA);
      expect(efeitos.envios).toEqual([]);
      expect(porId("a1")).toMatchObject({ status, outcome_reason: motivo });
      expect(efeitos.avisos).toEqual([{ id: "a1", motivo }]);
    });

    it("janela de 24 h fechada", async () => {
      // canal com restrição e o cliente escreveu há 30 h (ANTES do agendamento): a janela fechou
      const { portas, efeitos, porId } = dubles({
        linhas: [agendada()],
        conversa: { ...conversaOk, provider: "meta_cloud", lastInboundAt: ha(30 * 60) },
      });
      await dispararAgendadas(portas, AGORA);
      expect(efeitos.envios).toEqual([]);
      expect(porId("a1")).toMatchObject({ status: "failed", outcome_reason: MOTIVO_AGENDADA.janela_fechada });
      expect(efeitos.avisos).toHaveLength(1);
    });

    it("autor removido ou sem papel de atendimento", async () => {
      const { portas, efeitos, porId } = dubles({ linhas: [agendada()], autorAtende: false });
      await dispararAgendadas(portas, AGORA);
      expect(efeitos.envios).toEqual([]);
      expect(porId("a1")).toMatchObject({ status: "failed", outcome_reason: MOTIVO_AGENDADA.autor_sem_acesso });
      expect(efeitos.avisos).toHaveLength(1);
    });

    it("autor apagado (author_user_id nulo) não envia", async () => {
      const { portas, efeitos, porId } = dubles({ linhas: [agendada({ author_user_id: null })] });
      await dispararAgendadas(portas, AGORA);
      expect(efeitos.envios).toEqual([]);
      expect(porId("a1").outcome_reason).toBe(MOTIVO_AGENDADA.autor_sem_acesso);
    });
  });

  it("CA-26: o cliente escreveu depois do agendamento — não envia, cancela e avisa", async () => {
    const { portas, efeitos, porId } = dubles({
      linhas: [agendada()],
      conversa: { ...conversaOk, lastInboundAt: ha(30) }, // depois de created_at (ha 120)
    });
    const r = await dispararAgendadas(portas, AGORA);
    expect(efeitos.envios).toEqual([]);
    expect(porId("a1")).toMatchObject({ status: "cancelled", outcome_reason: MOTIVO_AGENDADA.cliente_respondeu });
    expect(efeitos.avisos).toEqual([{ id: "a1", motivo: MOTIVO_AGENDADA.cliente_respondeu }]);
    expect(r.canceladas).toBe(1);
  });

  it("CA-26: resposta ANTES do agendamento não cancela", async () => {
    const { portas, efeitos } = dubles({ linhas: [agendada()], conversa: { ...conversaOk, lastInboundAt: ha(200) } });
    await dispararAgendadas(portas, AGORA);
    expect(efeitos.envios).toEqual(["a1"]);
  });

  it("CA-27: duas rodadas simultâneas produzem um único envio", async () => {
    const cfg = dubles({ linhas: [agendada()] });
    const [r1, r2] = await Promise.all([dispararAgendadas(cfg.portas, AGORA), dispararAgendadas(cfg.portas, AGORA)]);
    expect(cfg.efeitos.envios).toEqual(["a1"]);
    expect(r1.enviadas + r2.enviadas).toBe(1);
  });

  it("CA-27: linha em envio há mais de 5 min vira falha com aviso, sem novo envio", async () => {
    const { portas, efeitos, porId } = dubles({
      linhas: [agendada({ status: "sending", claimed_at: ha(6) })],
    });
    const r = await dispararAgendadas(portas, AGORA);
    expect(efeitos.envios).toEqual([]);
    expect(porId("a1")).toMatchObject({ status: "failed", outcome_reason: MOTIVO_AGENDADA.envio_sem_confirmacao });
    expect(efeitos.avisos).toEqual([{ id: "a1", motivo: MOTIVO_AGENDADA.envio_sem_confirmacao }]);
    expect(r.presasEncerradas).toBe(1);
  });

  it("CA-27: linha em envio há MENOS de 5 min não é tocada (o envio pode estar a caminho)", async () => {
    const { portas, porId } = dubles({ linhas: [agendada({ status: "sending", claimed_at: ha(2) })] });
    await dispararAgendadas(portas, AGORA);
    expect(porId("a1").status).toBe("sending");
  });

  describe("CA-28: o handler devolve a mensagem sem ter enviado", () => {
    it.each(["queued", "failed", "sending"])("status %s vira falha com aviso", async (status) => {
      const { portas, efeitos, porId } = dubles({ linhas: [agendada()], envio: { status, id: "m1" } });
      await dispararAgendadas(portas, AGORA);
      expect(efeitos.envios).toEqual(["a1"]); // chamou uma vez…
      expect(porId("a1")).toMatchObject({ status: "failed", outcome_reason: MOTIVO_AGENDADA.envio_nao_saiu });
      expect(efeitos.avisos).toHaveLength(1);
    });

    it.each(["sent", "delivered", "read"])("status %s é enviada", async (status) => {
      const { portas, porId } = dubles({ linhas: [agendada()], envio: { status, id: "m9" } });
      await dispararAgendadas(portas, AGORA);
      expect(porId("a1")).toMatchObject({ status: "sent", message_id: "m9" });
    });

    it("exceção do handler vira falha, sem segunda tentativa", async () => {
      const { portas, efeitos, porId } = dubles({ linhas: [agendada()], envio: new Error("boom") });
      await dispararAgendadas(portas, AGORA);
      await dispararAgendadas(portas, AGORA); // a próxima rodada não reenvia
      expect(efeitos.envios).toEqual(["a1"]);
      expect(porId("a1")).toMatchObject({ status: "failed", outcome_reason: MOTIVO_AGENDADA.envio_recusado });
    });

    it("recusa de janela do handler registra o motivo certo", async () => {
      const { portas, porId } = dubles({ linhas: [agendada()], envio: new Error("janela") });
      await dispararAgendadas(portas, AGORA);
      expect(porId("a1").outcome_reason).toBe(MOTIVO_AGENDADA.janela_fechada);
    });
  });

  it("CA-29: disparo atrasado para fora da janela do número espera a abertura (volta a pending, sem aviso)", async () => {
    const { portas, efeitos, porId } = dubles({ linhas: [agendada()], proximaAbertura: "2026-12-10T10:00:00.000Z" });
    const r = await dispararAgendadas(portas, AGORA);
    expect(efeitos.envios).toEqual([]);
    expect(porId("a1")).toMatchObject({ status: "pending", claimed_at: null });
    expect(efeitos.avisos).toEqual([]);
    expect(r.adiadas).toBe(1);
    expect(houveEfeito(r)).toBe(false);
  });

  describe("CA-35: conversa transferida depois do agendamento", () => {
    it("autor deixou de ver a conversa: não envia, registra o motivo, avisa", async () => {
      const { portas, efeitos, porId } = dubles({
        linhas: [agendada()],
        conversa: { ...conversaOk, departmentId: "outro-setor" },
        autorAtende: false,
      });
      await dispararAgendadas(portas, AGORA);
      expect(efeitos.envios).toEqual([]);
      expect(porId("a1").outcome_reason).toBe(MOTIVO_AGENDADA.autor_sem_acesso);
      expect(efeitos.avisos).toHaveLength(1);
    });

    it("autor ainda vê: envia", async () => {
      const { portas, efeitos } = dubles({ linhas: [agendada()], conversa: { ...conversaOk, departmentId: "outro-setor" }, autorAtende: true });
      await dispararAgendadas(portas, AGORA);
      expect(efeitos.envios).toEqual(["a1"]);
    });
  });

  describe("leitura indisponível (review do #270): não envia e não insiste para sempre", () => {
    it("antes da tolerância volta a pending, sem envio e sem falha", async () => {
      const { portas, efeitos, porId } = dubles({ linhas: [agendada()], autorAtende: new Error("db fora") });
      const r = await dispararAgendadas(portas, AGORA);
      expect(efeitos.envios).toEqual([]);
      expect(porId("a1").status).toBe("pending");
      expect(r.adiadas).toBe(1);
    });

    it("depois da tolerância falha com aviso", async () => {
      const { portas, efeitos, porId } = dubles({
        linhas: [agendada({ scheduled_for: ha(45) })],
        conversa: new Error("db fora"),
      });
      await dispararAgendadas(portas, AGORA);
      expect(efeitos.envios).toEqual([]);
      expect(porId("a1")).toMatchObject({ status: "failed", outcome_reason: MOTIVO_AGENDADA.leitura_indisponivel });
      expect(efeitos.avisos).toHaveLength(1);
    });
  });

  it("CA-33: rodada sem efeito não conta como efeito; a que enviou, conta", async () => {
    const vazia = await dispararAgendadas(dubles({ linhas: [] }).portas, AGORA);
    expect(houveEfeito(vazia)).toBe(false);
    const cheia = await dispararAgendadas(dubles({ linhas: [agendada()] }).portas, AGORA);
    expect(houveEfeito(cheia)).toBe(true);
  });
});
