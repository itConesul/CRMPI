import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadEligibleAttendants } from "./eligibles";

function fixture(over: Record<string, unknown> = {}) {
  const filters: Array<[string, string, unknown]> = [];
  const rows: Record<string, unknown> = {
    channel_sessions: { id: "channel" }, channel_routing_policies: null,
    channel_routing_responsibles: [], user_organizations: [{ user_id: "ana" }],
    attendant_availability: [{ user_id: "ana", capacity: 2, schedule: {} }],
    conversations: [], conversation_assignment_events: [], ...over,
  };
  const db = { from(table: string) {
    const q = {
      select() { return q; }, order() { return q; },
      eq(key: string, value: unknown) { filters.push([table, key, value]); return q; },
      is(key: string, value: unknown) { filters.push([table, key, value]); return q; },
      in(key: string, value: unknown) { filters.push([table, key, value]); return q; },
      maybeSingle() { return Promise.resolve({ data: rows[table], error: null }); },
      then(resolve: (x: unknown) => unknown) {
        return Promise.resolve(rows[table] instanceof Error
          ? { data: null, error: rows[table] }
          : { data: rows[table], error: null }).then(resolve);
      },
    }; return q;
  } } as unknown as SupabaseClient;
  return { db, filters };
}
// `departmentId` é obrigatório no escopo (spec 68): conversa sem departamento = null, e nada muda.
const scope = { kind: "conversation_channel", channelSessionId: "channel", departmentId: null } as const;
const now = new Date("2026-09-06T15:00:00Z");
describe("elegibilidade com origem explícita", () => {
  it("política vazia não cai no conjunto legado", async () => {
    const { db } = fixture({ channel_routing_policies: { id: "policy" } });
    expect(await loadEligibleAttendants(db, "org", now, scope)).toEqual([]);
  });
  it("membro revogado não recebe mesmo com disponibilidade legada", async () => {
    const { db } = fixture({ user_organizations: [] });
    expect(await loadEligibleAttendants(db, "org", now, scope)).toEqual([]);
  });
  it("capacidade é global e histórico é apenas do canal, com org nas duas tabelas", async () => {
    const { db, filters } = fixture();
    expect(await loadEligibleAttendants(db, "org", now, scope)).toMatchObject([{ userId: "ana" }]);
    expect(filters).toContainEqual(["conversation_assignment_events", "conversations.channel_session_id", "channel"]);
    expect(filters).toContainEqual(["conversation_assignment_events", "conversations.organization_id", "org"]);
    expect(filters).not.toContainEqual(["conversations", "channel_session_id", "channel"]);
  });
  describe("número com departamento (spec 263): o rodízio é do setor", () => {
    const equipe2 = {
      user_organizations: [{ user_id: "ana", role: "agent" }, { user_id: "bia", role: "agent" }],
      attendant_availability: [
        { user_id: "ana", capacity: 2, schedule: {} },
        { user_id: "bia", capacity: 2, schedule: {} },
      ],
    };
    it("só quem é do departamento do número entra no rodízio", async () => {
      const { db } = fixture({ ...equipe2, channel_sessions: { id: "channel", department_id: "suporte" }, department_members: [{ user_id: "ana" }] });
      expect((await loadEligibleAttendants(db, "org", now, scope)).map((c) => c.userId)).toEqual(["ana"]);
    });
    it("departamento sem ninguém: vazio (a conversa fica na fila, não vai para quem é de fora)", async () => {
      const { db } = fixture({ ...equipe2, channel_sessions: { id: "channel", department_id: "suporte" }, department_members: [] });
      expect(await loadEligibleAttendants(db, "org", now, scope)).toEqual([]);
    });
    it("número SEM departamento: como antes, todos os elegíveis", async () => {
      const { db } = fixture({ ...equipe2, channel_sessions: { id: "channel", department_id: null } });
      expect((await loadEligibleAttendants(db, "org", now, scope)).map((c) => c.userId).sort()).toEqual(["ana", "bia"]);
    });
  });
  describe("departamento da CONVERSA (spec 68, PRD-02)", () => {
    const comSetor = (departmentId: string | null) => ({ ...scope, departmentId });
    const ligado = { organizations: { settings: { department_isolation: { enabled: true } } } };
    const desligado = { organizations: { settings: {} } };
    const equipe = {
      user_organizations: [
        { user_id: "ana", role: "agent" },
        { user_id: "bia", role: "agent" },
        { user_id: "gil", role: "manager" },
        { user_id: "ada", role: "admin" },
      ],
      attendant_availability: ["ana", "bia", "gil", "ada"].map((user_id) => ({ user_id, capacity: 2, schedule: {} })),
    };
    const ids = async (db: SupabaseClient, s = comSetor("A")) =>
      (await loadEligibleAttendants(db, "org", now, s)).map((c) => c.userId).sort();

    it("CA-01: com o isolamento ligado, só os membros do departamento da conversa", async () => {
      const { db, filters } = fixture({ ...equipe, ...ligado, department_members: [{ user_id: "ana" }] });
      expect(await ids(db)).toEqual(["ana"]);
      expect(filters).toContainEqual(["department_members", "department_id", "A"]);
      expect(filters).toContainEqual(["department_members", "organization_id", "org"]);
    });

    it("CA-02: manager e admin que não são membros não entram no rodízio do departamento", async () => {
      const { db } = fixture({ ...equipe, ...ligado, department_members: [{ user_id: "ana" }] });
      const elegiveis = await ids(db);
      expect(elegiveis).not.toContain("gil");
      expect(elegiveis).not.toContain("ada");
    });

    it("CA-03: isolamento desligado — a conversa com departamento segue o número, como antes", async () => {
      const semNumero = fixture({ ...equipe, ...desligado, channel_sessions: { id: "channel", department_id: null } });
      expect(await ids(semNumero.db)).toEqual(["ada", "ana", "bia", "gil"]);
      const comNumero = fixture({
        ...equipe, ...desligado, channel_sessions: { id: "channel", department_id: "suporte" },
        department_members: [{ user_id: "bia" }],
      });
      expect(await ids(comNumero.db)).toEqual(["bia"]);
      // e o departamento da conversa NEM é consultado quando o interruptor está desligado
      expect(comNumero.filters).not.toContainEqual(["department_members", "department_id", "A"]);
    });

    it("CA-03: conversa SEM departamento, com o isolamento ligado, segue o número", async () => {
      const sem = fixture({ ...equipe, ...ligado, channel_sessions: { id: "channel", department_id: null } });
      expect(await ids(sem.db, comSetor(null))).toEqual(["ada", "ana", "bia", "gil"]);
      expect(sem.filters.some(([t]) => t === "department_members")).toBe(false);
      // sem departamento na conversa, o interruptor nem é lido: uma leitura de `organizations` a menos que com ele
      // (o expediente já lê a mesma tabela uma vez, por isso a comparação é relativa)
      const com = fixture({ ...equipe, ...ligado, channel_sessions: { id: "channel", department_id: null }, department_members: [{ user_id: "ana" }] });
      await ids(com.db, comSetor("A"));
      const lidas = (f: typeof sem.filters) => f.filter(([t]) => t === "organizations").length;
      expect(lidas(sem.filters)).toBe(lidas(com.filters) - 1);
    });

    it("CA-04: responsáveis do número que não são do departamento não são elegíveis; sem interseção, vazio", async () => {
      const base = { ...equipe, ...ligado, channel_routing_policies: { id: "policy" } };
      const inter = fixture({
        ...base, channel_routing_responsibles: [{ user_id: "ana" }, { user_id: "bia" }],
        department_members: [{ user_id: "ana" }, { user_id: "gil" }],
      });
      expect(await ids(inter.db)).toEqual(["ana"]);
      const vazia = fixture({ ...base, channel_routing_responsibles: [{ user_id: "bia" }], department_members: [{ user_id: "ana" }] });
      expect(await ids(vazia.db)).toEqual([]);
    });

    it("CA-05: falha ao ler o interruptor ou os membros não devolve candidatos", async () => {
      const semInterruptor = fixture({ ...equipe, organizations: undefined });
      semInterruptor.db.from = ((orig) => (t: string) =>
        t === "organizations"
          ? ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: { message: "offline" } }) }) }) })
          : orig(t))(semInterruptor.db.from.bind(semInterruptor.db)) as never;
      await expect(ids(semInterruptor.db)).rejects.toThrow(/offline/);

      const semMembros = fixture({ ...equipe, ...ligado, department_members: new Error("offline") });
      await expect(ids(semMembros.db)).rejects.toThrow("offline");
    });

    it("CA-10: número do departamento A e conversa do B — vale o da conversa, não a soma", async () => {
      const { db, filters } = fixture({
        ...equipe, ...ligado, channel_sessions: { id: "channel", department_id: "A" },
        // o fixture devolve a mesma lista para qualquer department_id: o que se prova é QUAL id foi consultado
        department_members: [{ user_id: "bia" }],
      });
      const r = await loadEligibleAttendants(db, "org", now, comSetor("B"));
      expect(r.map((c) => c.userId)).toEqual(["bia"]);
      const consultados = filters.filter(([t, k]) => t === "department_members" && k === "department_id").map(([, , v]) => v);
      expect(consultados).toEqual(["B"]); // só o da conversa: nem o do número, nem os dois
    });

    it("o resumo global não ganha departamento: não consulta os membros de nenhum", async () => {
      const { db, filters } = fixture({ ...equipe, ...ligado });
      await loadEligibleAttendants(db, "org", now, { kind: "organization_summary" });
      expect(filters.some(([t]) => t === "department_members")).toBe(false);
    });
  });
  it("resumo global não consulta política", async () => {
    const { db, filters } = fixture();
    await loadEligibleAttendants(db, "org", now, { kind: "organization_summary" });
    expect(filters.some(([table]) => table === "channel_routing_policies")).toBe(false);
  });
  describe("expediente da organização (RF-12 e RF-6)", () => {
    // `now` é um domingo 12:00 em São Paulo; a janela é só de segunda, 08:00–09:00 ⇒ FORA do expediente.
    const foraDoExpediente = {
      organizations: {
        settings: { business_hours: { timezone: "America/Sao_Paulo", windows: [{ dow: 1, start: "08:00", end: "09:00" }] } },
      },
    };
    const equipe = {
      user_organizations: [
        { user_id: "ana", role: "agent" },
        { user_id: "bia", role: "manager" },
        { user_id: "cris", role: "admin" },
      ],
      attendant_availability: [
        { user_id: "ana", capacity: 2, schedule: {} },
        { user_id: "bia", capacity: 2, schedule: {} },
        { user_id: "cris", capacity: 2, schedule: {} },
      ],
    };

    it("fora do expediente só o `agent` sai da distribuição; manager e admin continuam elegíveis", async () => {
      const { db } = fixture({ ...equipe, ...foraDoExpediente });
      const ids = (await loadEligibleAttendants(db, "org", now, scope)).map((c) => c.userId).sort();
      expect(ids).toEqual(["bia", "cris"]);
    });

    it("sem expediente configurado o `agent` segue elegível (comportamento de antes)", async () => {
      const { db } = fixture({ ...equipe });
      const ids = (await loadEligibleAttendants(db, "org", now, scope)).map((c) => c.userId).sort();
      expect(ids).toEqual(["ana", "bia", "cris"]);
    });
  });
  it("canal inexistente não autoriza fallback", async () => {
    const { db } = fixture({ channel_sessions: null });
    await expect(loadEligibleAttendants(db, "org", now, scope)).rejects.toThrow("routing_channel_invalid");
  });
  it("erro de banco não vira sem elegível", async () => {
    const { db } = fixture({ attendant_availability: new Error("offline") });
    await expect(loadEligibleAttendants(db, "org", now, scope)).rejects.toThrow("offline");
  });
});
