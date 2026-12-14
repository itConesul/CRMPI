import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { CPF_ENCRYPTION_KEY: "k3y-de-teste-com-mais-de-trinta-e-dois-caracteres==" } }));

import { resolverEmpresa, normalizeCnpj } from "@/lib/companies/resolver-empresa";
import { ordemDeIdentidade, resolverIdentidade } from "@/lib/contacts/resolver-identidade";

/**
 * Cliente falso: cada `from(tabela)` devolve as linhas configuradas para (tabela, coluna-filtro), e registra os filtros
 * usados. É o bastante porque a regra sob teste é a ORDEM e o que cada resultado significa, não o PostgREST.
 */
type Linhas = Record<string, Array<{ id: string }>>;

function clienteFalso(linhas: Linhas, existeForaDoAlcance = false) {
  const filtros: Array<{ tabela: string; coluna: string }> = [];
  const rpcs: string[] = [];
  const client = {
    from(tabela: string) {
      let coluna = "";
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (c: string) => {
          if (["cpf_hash", "email_normalized", "cnpj"].includes(c)) coluna = c;
          return q;
        },
        in: (c: string) => {
          coluna = c;
          return q;
        },
        ilike: (c: string) => {
          coluna = c;
          return q;
        },
        is: () => q,
        limit: () => q,
        then: (res: (v: unknown) => unknown) => {
          filtros.push({ tabela, coluna });
          return Promise.resolve({ data: linhas[`${tabela}:${coluna}`] ?? [], error: null }).then(res);
        },
      };
      return q;
    },
    rpc: (nome: string) => {
      rpcs.push(nome);
      return Promise.resolve({ data: existeForaDoAlcance, error: null });
    },
  };
  return { client: client as unknown as SupabaseClient, filtros, rpcs };
}

const ORG = "0270aaaa-0000-4000-8000-000000000001";
const CPF = "529.982.247-25";

describe("ordemDeIdentidade", () => {
  it("sem configuração, ou com configuração inválida, vale o padrão cpf → telefone → e-mail", () => {
    const padrao = ["cpf", "phone_e164", "email"];
    expect(ordemDeIdentidade(null)).toEqual(padrao);
    expect(ordemDeIdentidade({})).toEqual(padrao);
    expect(ordemDeIdentidade({ identity_resolution: { fields_in_priority_order: [] } })).toEqual(padrao);
    expect(ordemDeIdentidade({ identity_resolution: { fields_in_priority_order: ["rg", 7] } })).toEqual(padrao);
  });

  it("respeita a ordem do funil e ignora campo desconhecido e repetido", () => {
    expect(
      ordemDeIdentidade({ identity_resolution: { fields_in_priority_order: ["email", "rg", "cpf", "email"] } }),
    ).toEqual(["email", "cpf"]);
  });
});

describe("resolverIdentidade", () => {
  it("acha por CPF e para ali: não consulta telefone nem e-mail", async () => {
    const { client, filtros } = clienteFalso({ "contacts:cpf_hash": [{ id: "p1" }] });
    const r = await resolverIdentidade(client, ORG, { cpf: CPF, phone: "+5511987654321", email: "a@b.co" });
    expect(r).toEqual({ status: "achou", campo: "cpf", contact_id: "p1" });
    expect(filtros.map((f) => f.coluna)).toEqual(["cpf_hash"]);
  });

  it("sem CPF informado, segue para o telefone, depois o e-mail, na ordem do funil", async () => {
    const { client, filtros } = clienteFalso({ "contacts:email_normalized": [{ id: "p2" }] });
    const r = await resolverIdentidade(client, ORG, { phone: "+5511987654321", email: " A@B.co " });
    expect(r).toEqual({ status: "achou", campo: "email", contact_id: "p2" });
    expect(filtros.map((f) => f.coluna)).toEqual(["phone_number", "email_normalized"]);

    const invertida = clienteFalso({ "contacts:email_normalized": [{ id: "p2" }] });
    await resolverIdentidade(invertida.client, ORG, { phone: "+5511987654321", email: "a@b.co" }, ["email", "phone_e164"]);
    expect(invertida.filtros.map((f) => f.coluna)).toEqual(["email_normalized"]);
  });

  it("mais de um candidato NUNCA é escolhido sozinho", async () => {
    const { client } = clienteFalso({ "contacts:phone_number": [{ id: "p1" }, { id: "p2" }] });
    const r = await resolverIdentidade(client, ORG, { phone: "+5511987654321" });
    expect(r).toEqual({ status: "varios", campo: "phone_e164", contact_ids: ["p1", "p2"] });
  });

  it("CPF que existe só fora do alcance vira fora_do_alcance, sem id", async () => {
    const { client, rpcs } = clienteFalso({}, true);
    const r = await resolverIdentidade(client, ORG, { cpf: CPF });
    expect(r).toEqual({ status: "fora_do_alcance", campo: "cpf" });
    expect(rpcs).toEqual(["fn_contact_exists_by_document"]);
  });

  it("CPF visível não pergunta pela existência fora do alcance", async () => {
    const { client, rpcs } = clienteFalso({ "contacts:cpf_hash": [{ id: "p1" }] }, true);
    await resolverIdentidade(client, ORG, { cpf: CPF });
    expect(rpcs).toEqual([]);
  });

  it("achar por e-mail vence o 'fora do alcance' do CPF: a pessoa visível é a resposta", async () => {
    const { client } = clienteFalso({ "contacts:email_normalized": [{ id: "p9" }] }, true);
    const r = await resolverIdentidade(client, ORG, { cpf: CPF, email: "a@b.co" });
    expect(r).toEqual({ status: "achou", campo: "email", contact_id: "p9" });
  });

  it("nada informado, ou nada achado, devolve nada", async () => {
    expect(await resolverIdentidade(clienteFalso({}).client, ORG, {})).toEqual({ status: "nada" });
    expect(await resolverIdentidade(clienteFalso({}).client, ORG, { email: "x@y.co" })).toEqual({ status: "nada" });
  });

  it("a resposta não carrega o valor consultado (CPF, telefone, e-mail)", async () => {
    const { client } = clienteFalso({ "contacts:cpf_hash": [{ id: "p1" }] });
    const r = JSON.stringify(await resolverIdentidade(client, ORG, { cpf: CPF, phone: "+5511987654321", email: "a@b.co" }));
    expect(r).not.toMatch(/52998224725|529\.982|987654321|a@b\.co/);
  });
});

describe("resolverEmpresa", () => {
  it("normaliza o CNPJ: sem máscara e em maiúsculas", () => {
    expect(normalizeCnpj("12.345.678/0001-95")).toBe("12345678000195");
    expect(normalizeCnpj("ab.cde.fgh/0001-95")).toBe("ABCDEFGH000195");
  });

  it("CNPJ vence o nome, e o nome nem é consultado", async () => {
    const { client, filtros } = clienteFalso({ "crm_companies:cnpj": [{ id: "c1" }] });
    const r = await resolverEmpresa(client, ORG, { cnpj: "12.345.678/0001-95", name: "Acme" });
    expect(r).toEqual({ status: "achou", campo: "cnpj", company_id: "c1" });
    expect(filtros.map((f) => f.coluna)).toEqual(["cnpj"]);
  });

  it("sem CNPJ achado, cai no nome; um achado por nome diz que veio do nome", async () => {
    const { client, filtros } = clienteFalso({ "crm_companies:name": [{ id: "c2" }] });
    const r = await resolverEmpresa(client, ORG, { cnpj: "12345678000195", name: "Acme" });
    expect(r).toEqual({ status: "achou", campo: "nome", company_id: "c2" });
    expect(filtros.map((f) => f.coluna)).toEqual(["cnpj", "name"]);
  });

  it("dois achados por nome nunca viram escolha automática", async () => {
    const { client } = clienteFalso({ "crm_companies:name": [{ id: "c2" }, { id: "c3" }] });
    expect(await resolverEmpresa(client, ORG, { name: "Acme" })).toEqual({
      status: "varios",
      campo: "nome",
      company_ids: ["c2", "c3"],
    });
  });

  it("sem CNPJ nem nome, ou sem achado, devolve nada", async () => {
    expect(await resolverEmpresa(clienteFalso({}).client, ORG, {})).toEqual({ status: "nada" });
    expect(await resolverEmpresa(clienteFalso({}).client, ORG, { name: "   " })).toEqual({ status: "nada" });
    expect(await resolverEmpresa(clienteFalso({}).client, ORG, { name: "Acme" })).toEqual({ status: "nada" });
  });
});
