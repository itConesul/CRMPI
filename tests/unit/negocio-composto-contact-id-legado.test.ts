/**
 * `contact_id` no topo do corpo, junto de `company` ou `participants`, NÃO pode ser descartado em silêncio (achado no review do #322).
 *
 * `createLeadSchema` só proíbe `contact_id` COM `person`. Então `{ contact_id, company: {...} }` valida, entra no caminho
 * composto (`composto = person || company || participants`), e esse caminho monta o `negocio` sem `contact_id` e a `entrada`
 * só com `person/company/participants`. A função do banco recebe `p_pessoa = null` e o negócio nasce SEM a pessoa.
 *
 * Garantia: a pessoa que o cliente mandou chega a `criarNegocioComposto` como `person`.
 * Sem o conserto do handler, os dois casos de `contact_id` + `company`/`participants` reprovam.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { CPF_ENCRYPTION_KEY: "k3y-de-teste-com-mais-de-trinta-e-dois-caracteres==" } }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ rpc: () => Promise.resolve({ data: null, error: null }) }),
}));
vi.mock("@/lib/atendimento/origem", () => ({ observeServiceOrigin: vi.fn(async () => null) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/leads/activity-emitter", () => ({
  emitLeadActivity: vi.fn(async () => undefined),
  stageChangeReason: vi.fn(),
}));
vi.mock("@/lib/leads/criar-negocio", () => ({ criarNegocioComposto: vi.fn() }));

import { createLeadHandler } from "@/app/api/v1/leads/_handler";
import { criarNegocioComposto } from "@/lib/leads/criar-negocio";
import { createLeadSchema } from "@/lib/schemas";

const ORG = "0270dddd-0000-4000-8000-000000000001";
const ATOR = "0270dddd-1111-4000-8000-000000000001";
const FUNIL = "0270dddd-4444-4000-8000-000000000001";
const ETAPA = "0270dddd-5555-4000-8000-000000000001";
const PESSOA = "0270dddd-3333-4000-8000-000000000001";
const EMPRESA = "0270dddd-2222-4000-8000-000000000001";
const OUTRA = "0270dddd-3333-4000-8000-000000000002";

/** Cliente de sessão mínimo: a etapa é do funil, não há negócio na etapa, e o negócio recém-criado pode ser relido. */
function sessao() {
  const q: Record<string, unknown> = {};
  let tabela = "";
  const resposta = () => {
    if (tabela === "crm_stages") return { data: { id: ETAPA, pipeline_id: FUNIL, organization_id: ORG }, error: null };
    if (tabela === "crm_leads") return { data: { id: "L1", title: "x", contact_id: null }, error: null };
    return { data: null, error: null };
  };
  for (const m of ["select", "eq", "is", "order", "limit", "in"]) q[m] = () => q;
  q.maybeSingle = () => Promise.resolve(resposta());
  q.single = () => Promise.resolve(resposta());
  return {
    from: (t: string) => ((tabela = t), q),
    rpc: () => Promise.resolve({ data: true, error: null }),
  } as unknown as SupabaseClient;
}

const ctx = { organization_id: ORG, actor: { type: "user" as const, id: ATOR }, requestId: "req-1" };

beforeEach(() => {
  vi.mocked(criarNegocioComposto).mockReset();
  vi.mocked(criarNegocioComposto).mockResolvedValue({
    lead_id: "L1",
    contact_id: null,
    company_id: null,
    contact_created: false,
    company_created: false,
    participant_ids: [],
    person_reused: false,
    company_reused: false,
  });
});

/** O que chegou à função composta, e o que o banco receberia como pessoa. */
async function criarComo(corpo: Record<string, unknown>) {
  const input = createLeadSchema.parse({ pipeline_id: FUNIL, stage_id: ETAPA, title: "Negócio", ...corpo });
  await createLeadHandler(sessao(), ctx, input, { papel: "manager" });
  expect(criarNegocioComposto).toHaveBeenCalledTimes(1);
  return vi.mocked(criarNegocioComposto).mock.calls[0]![0];
}

describe("contact_id legado no cadastro composto", () => {
  it("o schema ACEITA contact_id junto de company (é o que deixa o buraco aberto)", () => {
    const r = createLeadSchema.safeParse({ pipeline_id: FUNIL, stage_id: ETAPA, title: "Negócio", contact_id: PESSOA, company: { company_id: EMPRESA } });
    expect(r.success).toBe(true);
  });

  it("contact_id + company: a pessoa chega à criação composta", async () => {
    const { entrada, negocio } = await criarComo({ contact_id: PESSOA, company: { company_id: EMPRESA } });
    const pessoaChegou = (entrada.person && "contact_id" in entrada.person && entrada.person.contact_id === PESSOA) || negocio.contact_id === PESSOA;
    expect(pessoaChegou, "a pessoa mandada em contact_id foi descartada: o negócio nasceria com contact_id nulo").toBe(true);
  });

  it("contact_id + participants: a pessoa chega à criação composta", async () => {
    const { entrada, negocio } = await criarComo({ contact_id: PESSOA, participants: [{ contact_id: OUTRA, role: "Sócio" }] });
    const pessoaChegou = (entrada.person && "contact_id" in entrada.person && entrada.person.contact_id === PESSOA) || negocio.contact_id === PESSOA;
    expect(pessoaChegou, "a pessoa mandada em contact_id foi descartada: o negócio nasceria com contact_id nulo").toBe(true);
  });

  it("controle: person.contact_id continua chegando (o caminho que os testes do PR cobrem)", async () => {
    const { entrada } = await criarComo({ person: { contact_id: PESSOA }, company: { company_id: EMPRESA } });
    expect(entrada.person).toEqual({ contact_id: PESSOA });
  });
});
