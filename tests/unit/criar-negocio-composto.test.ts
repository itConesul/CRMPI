/**
 * Cadastro COMPOSTO do negócio (spec negocio-como-centro, T2b) — o que a rota decide ANTES e DEPOIS de `fn_criar_negocio`.
 * A atomicidade em si é do banco (`tests/invariants/negocio-criar.test.ts`); aqui estão as decisões de código:
 * corrida de CPF (23505 → reaproveita a pessoa visível; fora do alcance → 409), idempotência, alcance e LGPD.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { CPF_ENCRYPTION_KEY: "k3y-de-teste-com-mais-de-trinta-e-dois-caracteres==" } }));

import type { ApiError } from "@/lib/api/types";
import { criarNegocioComposto, type ContextoDoNegocio } from "@/lib/leads/criar-negocio";

const ORG = "0270bbbb-0000-4000-8000-000000000001";
const ATOR = "0270bbbb-1111-4000-8000-000000000001";
const FUNIL = "0270bbbb-4444-4000-8000-000000000001";
const ETAPA = "0270bbbb-5555-4000-8000-000000000001";
const PESSOA = "0270bbbb-3333-4000-8000-000000000001";
const EMPRESA = "0270bbbb-2222-4000-8000-000000000001";
const CPF = "529.982.247-25";
const EMAIL = "segredo.pessoa@example.com";

const ctx = (papel: ContextoDoNegocio["papel"] = "manager"): ContextoDoNegocio => ({
  organizationId: ORG,
  actorUserId: ATOR,
  papel,
  requestId: "req-1",
});
const NEGOCIO = { pipeline_id: FUNIL, stage_id: ETAPA, title: "Negócio", source: "manual", position_in_stage: 1000 };

/** Sessão: `visiveis` lista o que a RLS deixa enxergar, por tabela; `rpc` responde fn_can_view_lead. */
function sessao(opts: {
  visiveis?: Record<string, string[]>;
  porColuna?: Record<string, Array<{ id: string }>>;
  podeVerComoDono?: boolean;
  lead?: { id: string; contact_id: string | null; company_id: string | null } | null;
}) {
  const from = (tabela: string) => {
    let id: string | null = null;
    let coluna = "";
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (c: string, v: string) => {
        if (c === "id") id = v;
        if (["cpf_hash", "email_normalized", "cnpj", "external_id"].includes(c)) coluna = c;
        return q;
      },
      in: (c: string) => ((coluna = c), q),
      ilike: (c: string) => ((coluna = c), q),
      is: () => q,
      limit: () => q,
      maybeSingle: () => {
        if (tabela === "crm_leads") return Promise.resolve({ data: opts.lead ?? null, error: null });
        const ok = id !== null && (opts.visiveis?.[tabela] ?? []).includes(id);
        return Promise.resolve({ data: ok ? { id } : null, error: null });
      },
      then: (res: (v: unknown) => unknown) =>
        Promise.resolve({ data: opts.porColuna?.[`${tabela}:${coluna}`] ?? [], error: null }).then(res),
    };
    return q;
  };
  return {
    from,
    rpc: (nome: string) =>
      Promise.resolve({ data: nome === "fn_can_view_lead" ? opts.podeVerComoDono !== false : false, error: null }),
  } as unknown as SupabaseClient;
}
const funilVisivel = { crm_pipelines: [FUNIL], contacts: [PESSOA], crm_companies: [EMPRESA] };

type Resp = { data?: unknown; error?: { code?: string; message?: string; details?: string } };
function admin(respostas: Resp[]) {
  const chamadas: Array<Record<string, unknown>> = [];
  let i = 0;
  const client = {
    rpc: (_nome: string, args: Record<string, unknown>) => {
      chamadas.push(args);
      const r = respostas[Math.min(i++, respostas.length - 1)]!;
      return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
    },
  } as unknown as SupabaseClient;
  return { client, chamadas };
}
const OK = (extra: Record<string, unknown> = {}) => ({
  data: { lead_id: "L1", contact_id: PESSOA, company_id: null, contact_created: false, company_created: false, participant_ids: [], ...extra },
});
const COLISAO_CPF = {
  error: { code: "23505", message: 'duplicate key value violates unique constraint "uniq_contacts_org_cpf"', details: `Key (organization_id, email_normalized)=(${ORG}, ${EMAIL}) already exists.` },
};

async function falha(promessa: Promise<unknown>): Promise<ApiError> {
  try {
    await promessa;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("esperava uma falha");
}

describe("criação feliz", () => {
  it("pessoa e empresa novas: manda o CPF só como hash e bytes cifrados, nunca em claro", async () => {
    const { client, chamadas } = admin([OK({ contact_created: true, company_created: true })]);
    const r = await criarNegocioComposto({
      supabase: sessao({ visiveis: funilVisivel }),
      admin: client,
      ctx: ctx(),
      negocio: NEGOCIO,
      entrada: {
        person: { new: { name: "Ana", cpf: CPF, email: "ana@example.com" } },
        company: { new: { name: "Acme", cnpj: "12.345.678/0001-95" } },
      },
    });
    expect(r.contact_created && r.company_created).toBe(true);
    const enviado = JSON.stringify(chamadas[0]);
    expect(enviado).not.toMatch(/52998224725|529\.982\.247/);
    expect(enviado).toContain("cpf_hash");
    expect(enviado).toContain("cpf_encrypted");
    expect((chamadas[0]!.p_empresa as { new: { cnpj: string } }).new.cnpj).toBe("12345678000195");
  });

  it("a organização e o ator vão dos argumentos da sessão, não do corpo", async () => {
    const { client, chamadas } = admin([OK()]);
    await criarNegocioComposto({
      supabase: sessao({ visiveis: funilVisivel }),
      admin: client,
      ctx: ctx(),
      negocio: { ...NEGOCIO, organization_id: "intruso" },
      entrada: { person: { contact_id: PESSOA } },
    });
    expect(chamadas[0]).toMatchObject({ p_org: ORG, p_actor: ATOR });
  });
});

describe("alcance: nada que o usuário não vê chega à função", () => {
  it("pessoa, empresa e participante fora do alcance são 404 e a função nem é chamada", async () => {
    for (const entrada of [
      { person: { contact_id: "0270bbbb-3333-4000-8000-0000000000ff" } },
      { company: { company_id: "0270bbbb-2222-4000-8000-0000000000ff" } },
      { participants: [{ contact_id: "0270bbbb-3333-4000-8000-0000000000ff" }] },
    ]) {
      const { client, chamadas } = admin([OK()]);
      const e = await falha(criarNegocioComposto({ supabase: sessao({ visiveis: funilVisivel }), admin: client, ctx: ctx(), negocio: NEGOCIO, entrada }));
      expect(e.status).toBe(404);
      expect(chamadas).toHaveLength(0);
    }
  });

  it("funil que o usuário não vê é 404", async () => {
    const { client, chamadas } = admin([OK()]);
    const e = await falha(criarNegocioComposto({ supabase: sessao({ visiveis: {} }), admin: client, ctx: ctx(), negocio: NEGOCIO, entrada: {} }));
    expect(e.status).toBe(404);
    expect(chamadas).toHaveLength(0);
  });

  it("abaixo de gerente, dono que o usuário não enxerga é 403; gerente não precisa dessa checagem", async () => {
    const dono = { ...NEGOCIO, owner_user_id: "0270bbbb-1111-4000-8000-0000000000aa" };
    const a = admin([OK()]);
    const e = await falha(criarNegocioComposto({ supabase: sessao({ visiveis: funilVisivel, podeVerComoDono: false }), admin: a.client, ctx: ctx("agent"), negocio: dono, entrada: {} }));
    expect(e.status).toBe(403);
    expect(a.chamadas).toHaveLength(0);
    const b = admin([OK()]);
    await criarNegocioComposto({ supabase: sessao({ visiveis: funilVisivel, podeVerComoDono: false }), admin: b.client, ctx: ctx("manager"), negocio: dono, entrada: {} });
    expect(b.chamadas).toHaveLength(1);
  });
});

describe("corrida de CPF (condição b)", () => {
  const entrada = { person: { new: { name: "Ana", cpf: CPF } } };

  it("23505 e a pessoa já existe e é visível: devolve a existente, sem criar outra", async () => {
    const { client, chamadas } = admin([COLISAO_CPF, OK({ contact_id: PESSOA })]);
    const r = await criarNegocioComposto({
      supabase: sessao({ visiveis: funilVisivel, porColuna: { "contacts:cpf_hash": [{ id: PESSOA }] } }),
      admin: client,
      ctx: ctx(),
      negocio: NEGOCIO,
      entrada,
    });
    expect(r.person_reused).toBe(true);
    expect(r.contact_id).toBe(PESSOA);
    expect(chamadas).toHaveLength(2);
    expect(chamadas[1]!.p_pessoa).toEqual({ contact_id: PESSOA });
  });

  it("23505 e a pessoa existe FORA do alcance: 409 contact_exists_out_of_scope, sem id nem nome", async () => {
    const { client, chamadas } = admin([COLISAO_CPF]);
    const sb = sessao({ visiveis: funilVisivel });
    (sb as unknown as { rpc: unknown }).rpc = (nome: string) =>
      Promise.resolve({ data: nome === "fn_contact_exists_by_document" ? true : true, error: null });
    const e = await falha(criarNegocioComposto({ supabase: sb, admin: client, ctx: ctx(), negocio: NEGOCIO, entrada }));
    expect(e.status).toBe(409);
    expect(e.code).toBe("contact_exists_out_of_scope");
    expect(chamadas).toHaveLength(1);
    expect(JSON.stringify(e)).not.toContain(PESSOA);
  });

  it("23505 que não acha ninguém (índice de e-mail/telefone de pessoa fora do alcance): 409 genérico", async () => {
    const { client } = admin([COLISAO_CPF]);
    const e = await falha(criarNegocioComposto({ supabase: sessao({ visiveis: funilVisivel }), admin: client, ctx: ctx(), negocio: NEGOCIO, entrada: { person: { new: { name: "Ana", email: "ana@example.com" } } } }));
    expect(e.status).toBe(409);
    expect(e.code).toBe("contact_conflict");
  });

  it("só uma volta de recuperação: um segundo 23505 não vira laço", async () => {
    const { client, chamadas } = admin([COLISAO_CPF, COLISAO_CPF]);
    const e = await falha(criarNegocioComposto({
      supabase: sessao({ visiveis: funilVisivel, porColuna: { "contacts:cpf_hash": [{ id: PESSOA }] } }),
      admin: client, ctx: ctx(), negocio: NEGOCIO, entrada,
    }));
    expect(e.status).toBe(500);
    expect(chamadas).toHaveLength(2);
  });

  it("CNPJ repetido: reaproveita a empresa que já existe", async () => {
    const { client, chamadas } = admin([
      { error: { code: "23505", message: 'violates unique constraint "uniq_crm_companies_org_cnpj"' } },
      OK({ company_id: EMPRESA }),
    ]);
    const r = await criarNegocioComposto({
      supabase: sessao({ visiveis: funilVisivel, porColuna: { "crm_companies:cnpj": [{ id: EMPRESA }] } }),
      admin: client, ctx: ctx(), negocio: NEGOCIO,
      entrada: { company: { new: { name: "Acme", cnpj: "12345678000195" } } },
    });
    expect(r.company_reused).toBe(true);
    expect(chamadas[1]!.p_empresa).toEqual({ company_id: EMPRESA });
  });
});

describe("idempotência (CA-9)", () => {
  it("a chave vira external_id com prefixo; repetir devolve o negócio de antes sem criar outro", async () => {
    const chave = "0270cccc-0000-4000-8000-000000000001";
    const { client, chamadas } = admin([
      { error: { code: "23505", message: 'violates unique constraint "uniq_crm_leads_org_source_external"' } },
    ]);
    const r = await criarNegocioComposto({
      supabase: sessao({ visiveis: funilVisivel, lead: { id: "L-ANTIGO", contact_id: PESSOA, company_id: null } }),
      admin: client, ctx: ctx(), negocio: NEGOCIO, entrada: { person: { contact_id: PESSOA } }, idempotencyKey: chave,
    });
    expect(r.replay).toBe(true);
    expect(r.lead_id).toBe("L-ANTIGO");
    expect((chamadas[0]!.p_negocio as { external_id: string }).external_id).toBe(`idem:${chave}`);
    expect(chamadas).toHaveLength(1);
  });
});

describe("LGPD (condição d): nenhum valor de identidade em erro", () => {
  it("erro do banco com o e-mail no DETAIL vira frase fixa, sem o e-mail nem o CPF", async () => {
    const { client } = admin([{ error: { code: "XX000", message: `falhou para ${CPF}`, details: `Key (email)=(${EMAIL})` } }]);
    const e = await falha(criarNegocioComposto({ supabase: sessao({ visiveis: funilVisivel }), admin: client, ctx: ctx(), negocio: NEGOCIO, entrada: { person: { contact_id: PESSOA } } }));
    expect(e.status).toBe(500);
    const texto = JSON.stringify({ code: e.code, message: e.message });
    expect(texto).not.toContain(EMAIL);
    expect(texto).not.toMatch(/52998224725|529\.982/);
  });
});
