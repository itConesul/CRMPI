/** O único emissor conversacional que NÃO passa pelo funil grava a conversa por conta própria (T3.3 da #67). */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { triggerHandoff } from "./orchestrator";

const CONV = "44444444-4444-4444-8444-444444444444";
const ORG = "22222222-2222-4222-8222-222222222222";
const LEAD = "66666666-6666-4666-8666-666666666666";

const estado = vi.hoisted(() => ({
  erroNoInsert: null as string | null,
  inserts: [] as Array<{ tabela: string; row: Record<string, unknown> }>,
  rpc: [] as Array<{ fn: string; args: Record<string, unknown> }>,
}));

vi.mock("@/lib/ai/handoff/aviso-ao-lead", () => ({ avisarLeadDoCrm: async () => ({ avisado: true }) }));
vi.mock("@/lib/ai/elegibilidade/consulta-supabase", () => ({
  decidirElegibilidadeDaConversaViaSupabase: async () => ({ permite: true }),
}));
vi.mock("@/lib/leads/handoff-stage-move", () => ({ moverLeadParaEtapaDeHandoff: async () => undefined }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(), isServiceRoleConfigured: () => false }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const chain: any = {
        select: () => chain,
        update: () => chain,
        eq: () => chain,
        insert: (row: Record<string, unknown>) => {
          estado.inserts.push({ tabela, row });
          const erro =
            tabela === "crm_lead_activities" && estado.erroNoInsert ? { message: estado.erroNoInsert } : null;
          return Promise.resolve({ error: erro });
        },
        maybeSingle: () =>
          Promise.resolve({
            data: {
              id: CONV,
              organization_id: ORG,
              contact_id: null,
              last_handoff_at: null,
              last_handoff_reason: null,
            },
            error: null,
          }),
        then: (r: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(r),
      };
      return chain;
    },
    rpc: (fn: string, args: Record<string, unknown>) => {
      estado.rpc.push({ fn, args });
      return Promise.resolve({ error: null });
    },
  }),
}));

const atividade = () => estado.inserts.find((i) => i.tabela === "crm_lead_activities")?.row;
const falhas = () => estado.rpc.filter((c) => c.args.p_event_type === "crm.activity_write_failed");
const disparar = () =>
  triggerHandoff({ conversationId: CONV, organizationId: ORG, reason: "requested_human", leadId: LEAD });

beforeEach(() => {
  estado.erroNoInsert = null;
  estado.inserts.length = 0;
  estado.rpc.length = 0;
});

describe("triggerHandoff · a linha `handoff_triggered`", () => {
  it("grava `conversation_id` e mantém o `payload.conversation_id`", async () => {
    expect((await disparar()).triggered).toBe(true);
    expect(atividade()).toMatchObject({
      type: "handoff_triggered",
      conversation_id: CONV,
      payload: expect.objectContaining({ conversation_id: CONV }),
    });
    expect(falhas()).toHaveLength(0);
  });

  it("insert recusado: grava `crm.activity_write_failed` e o handoff segue", async () => {
    estado.erroNoInsert = "recusado";
    expect((await disparar()).triggered).toBe(true);
    expect(falhas()).toHaveLength(1);
    expect(falhas()[0]!.args).toMatchObject({ p_entity_id: LEAD, p_organization_id: ORG });
  });
});
