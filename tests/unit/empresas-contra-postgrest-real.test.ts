/**
 * #171 — a lista, a busca e o cursor de empresas contra um PostgREST DE VERDADE.
 *
 * Os testes de `app/api/v1/companies/route.test.ts` usam dublê, e dublê não prova que o `.or()` com
 * `ilike`, o cursor por nome e id e a contagem de contatos são aceitos pelo PostgREST. Este arquivo roda
 * o handler real (`listCompaniesHandler`, `getCompanyHandler`...) contra um PostgREST na frente do banco
 * do harness. Ele só roda quando `POSTGREST_URL` existe, então não pesa no `test:unit`.
 *
 * Como rodar: aplique o baseline num Postgres 15 com os papéis do Supabase (o prelúdio de
 * `scripts/test-db.sh`), suba um PostgREST apontando para ele e exporte:
 *   POSTGREST_URL, POSTGREST_JWT_AGENT, POSTGREST_JWT_MANAGER (HS256, claims `role` e `sub`),
 *   POSTGREST_AGENT_ID, POSTGREST_MANAGER_ID (os `sub` dos dois tokens),
 *   POSTGREST_ORG, POSTGREST_PIPELINE, POSTGREST_STAGE (uma organização com os dois como membros
 *   `agent` e `manager`, um funil e uma etapa).
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import {
  createCompanyHandler,
  deleteCompanyHandler,
  getCompanyHandler,
  listCompaniesHandler,
  patchCompanyHandler,
  type CompanyCtx,
} from "@/app/api/v1/companies/_handler";

import { companyCreateSchema } from "@/lib/schemas/companies";

vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => {}) }));

const URL_REAL = process.env.POSTGREST_URL;
const ORG = process.env.POSTGREST_ORG ?? "";
const PIPELINE = process.env.POSTGREST_PIPELINE ?? "";
const STAGE = process.env.POSTGREST_STAGE ?? "";

/** supabase-js fala em `/rest/v1`; o PostgREST do teste responde na raiz. */
function clienteComo(jwt: string): SupabaseClient {
  return createClient(URL_REAL ?? "http://localhost", "sem-chave", {
    auth: { persistSession: false },
    global: {
      headers: { Authorization: `Bearer ${jwt}` },
      fetch: (entrada, init) => fetch(String(entrada).replace("/rest/v1", ""), init),
    },
  });
}

/** Passa pelo schema da rota, que preenche os campos opcionais. */
const nova = (c: Record<string, unknown>) => companyCreateSchema.parse(c);

const ctx = (userId: string): CompanyCtx => ({ organizationId: ORG, userId, requestId: "req-real" });

describe.skipIf(!URL_REAL)("empresas contra PostgREST real", () => {
  const agente = clienteComo(process.env.POSTGREST_JWT_AGENT ?? "");
  const gestor = clienteComo(process.env.POSTGREST_JWT_MANAGER ?? "");
  const AGENT_ID = process.env.POSTGREST_AGENT_ID ?? "";
  const MANAGER_ID = process.env.POSTGREST_MANAGER_ID ?? "";
  const marca = `real-${Date.now()}`;

  // Nomes que quebrariam um filtro montado sem cuidado.
  const nomes = [
    `${marca} Alfa`,
    `${marca} Beta, Ltda (matriz)`,
    `${marca} "Gama" 100%_ok`,
    `${marca} Delta\\Sul`,
    `${marca} Épsilon`,
  ];

  it("cria, e a lista devolve todas em ordem, em páginas de 2, sem repetir nem perder", async () => {
    for (const name of nomes) {
      await createCompanyHandler(agente, ctx(AGENT_ID), nova({ name, cnpj: null }));
    }

    const vistos: string[] = [];
    let cursor: string | undefined;
    for (let pagina = 0; pagina < 10; pagina++) {
      const r = await listCompaniesHandler(agente, ctx(AGENT_ID), { search: marca, cursor, limit: 2 });
      vistos.push(...r.companies.map((c) => c.name));
      if (!r.has_more) break;
      expect(r.cursor).toBeTruthy();
      cursor = r.cursor ?? undefined;
    }
    expect(vistos).toHaveLength(nomes.length);
    expect(new Set(vistos).size).toBe(nomes.length);
    expect([...vistos].sort()).toEqual([...nomes].sort());
  });

  it("a busca acha por nome com vírgula, aspas, porcento e barra, e não trata % como curinga", async () => {
    for (const termo of ["Beta, Ltda (matriz)", '"Gama"', "100%_ok", "Delta\\Sul"]) {
      const r = await listCompaniesHandler(agente, ctx(AGENT_ID), { search: termo, limit: 25 });
      expect(r.companies.some((c) => c.name.includes(termo)), termo).toBe(true);
    }
    const curinga = await listCompaniesHandler(agente, ctx(AGENT_ID), { search: `${marca} %`, limit: 25 });
    expect(curinga.companies).toHaveLength(0);
  });

  it("a busca por CNPJ aceita a máscara e acha pelo número", async () => {
    const criada = await createCompanyHandler(agente, ctx(AGENT_ID), nova({ name: `${marca} Com CNPJ`, cnpj: "12ABC34501DE35" }));
    const r = await listCompaniesHandler(agente, ctx(AGENT_ID), { search: "12.ABC.345/01DE-35", limit: 25 });
    expect(r.companies.map((c) => c.id)).toContain(criada.id);
  });

  it("CNPJ repetido devolve 409 dizendo a empresa", async () => {
    await expect(
      createCompanyHandler(agente, ctx(AGENT_ID), nova({ name: `${marca} Repetida`, cnpj: "12ABC34501DE35" })),
    ).rejects.toMatchObject({ status: 409, code: "company_cnpj_taken", details: { company_name: `${marca} Com CNPJ` } });
  });

  it("endereço e inscrições: gravam como digitados, null limpa a parte, e o contato também tem as colunas (RF-7, RF-8)", async () => {
    const empresa = await createCompanyHandler(
      agente,
      ctx(AGENT_ID),
      nova({
        name: `${marca} Endereço`,
        postal_code: "30130-000",
        street: "Rua A",
        street_number: "S/N",
        city: "Belo Horizonte",
        state: "MG",
        state_registration: "123.456.789-00",
        municipal_registration: "M-12/34",
      }),
    );
    expect(empresa).toMatchObject({ postal_code: "30130-000", street_number: "S/N", state_registration: "123.456.789-00", municipal_registration: "M-12/34" });

    const limpa = await patchCompanyHandler(agente, ctx(AGENT_ID), empresa.id, nova({ name: empresa.name, city: null, state_registration: null }));
    expect(limpa.city).toBeNull();
    expect(limpa.state_registration).toBeNull();
    expect(limpa.street).toBe("Rua A");

    const contato = await agente
      .from("contacts")
      .insert({ organization_id: ORG, display_name: `${marca} contato`, street: "Rua do contato", city: "Contagem" })
      .select("id, postal_code, street, street_number, address_complement, district, city, state")
      .single();
    expect(contato.error).toBeNull();
    expect(contato.data).toMatchObject({ street: "Rua do contato", city: "Contagem", postal_code: null });
  });

  it("a página da empresa conta só contatos vivos e traz os negócios; apagar deixa os dois", async () => {
    const empresa = await createCompanyHandler(agente, ctx(AGENT_ID), nova({ name: `${marca} Página`, cnpj: null }));
    const novoContato = async (nome: string) => {
      const { data, error } = await agente
        .from("contacts")
        .insert({ organization_id: ORG, display_name: nome, company_id: empresa.id })
        .select("id")
        .single();
      expect(error).toBeNull();
      return (data as { id: string }).id;
    };
    const vivo = await novoContato(`${marca} vivo`);
    const absorvido = await novoContato(`${marca} absorvido`);
    await agente.from("contacts").update({ is_merged_into: vivo }).eq("id", absorvido);
    const { error: erroLead } = await agente.from("crm_leads").insert({
      organization_id: ORG,
      pipeline_id: PIPELINE,
      stage_id: STAGE,
      title: `${marca} negócio`,
      contact_id: vivo,
      owner_user_id: AGENT_ID,
    });
    expect(erroLead).toBeNull();

    const pagina = await getCompanyHandler(agente, ctx(AGENT_ID), empresa.id);
    expect(pagina.contacts_count).toBe(1);
    expect(pagina.contacts.map((c) => c.id)).toEqual([vivo]);
    expect(pagina.leads).toHaveLength(1);

    const alterada = await patchCompanyHandler(agente, ctx(AGENT_ID), empresa.id, { notes: "ok" });
    expect(alterada.notes).toBe("ok");

    await expect(deleteCompanyHandler(agente, ctx(AGENT_ID), empresa.id)).rejects.toBeDefined(); // agent não apaga
    await deleteCompanyHandler(gestor, ctx(MANAGER_ID), empresa.id);
    const { data: restante } = await agente.from("contacts").select("id, company_id").eq("id", vivo).single();
    expect(restante).toMatchObject({ id: vivo, company_id: null });
    const { count } = await agente.from("crm_leads").select("id", { count: "exact", head: true }).eq("contact_id", vivo);
    expect(count).toBe(1);
  });
});
