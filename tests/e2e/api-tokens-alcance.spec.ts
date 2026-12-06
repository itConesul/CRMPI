/**
 * Criar token de API pela tela exige escolher o alcance (PRD-01 / #67, T3.6, T7, CA-11), pelo browser.
 *
 * O admin abre Configurações › API tokens, não escolhe nada e o "Criar" fica desabilitado; escolhe departamentos, cria, e a
 * lista mostra o alcance. O service role só LÊ o que ficou gravado e limpa o que o teste criou.
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";

import { lerCreds, loginComoAdmin, type CredsE2E } from "./helpers/login-admin";

const TELA = "/app/settings/api-tokens";
const SETOR = `Alcance ${Date.now()}`;
const TOKEN = `Integração alcance ${Date.now()}`;

let creds: CredsE2E;
let orgId: string;
let service: SupabaseClient;
let setorId = "";

test.describe("alcance do token na tela", () => {
  test.describe.configure({ timeout: 180_000 });

  test.beforeAll(async () => {
    creds = lerCreds();
    orgId = (JSON.parse(fs.readFileSync(path.join(process.cwd(), ".e2e-creds.json"), "utf8")) as { org_id: string }).org_id;
    const c = credenciaisSupabaseDeTeste();
    service = createClient(c.url, c.serviceRole, { auth: { persistSession: false } });
    const { data, error } = await service.from("departments").insert({ organization_id: orgId, name: SETOR }).select("id").single();
    if (error) throw new Error(error.message);
    setorId = data.id;
  });

  test.afterAll(async () => {
    await service.from("api_tokens").delete().eq("organization_id", orgId).eq("name", TOKEN);
    await service.from("departments").delete().eq("id", setorId);
  });

  test("sem escolher o alcance não cria; escolhendo o departamento, cria e a lista mostra", async ({ page }) => {
    await loginComoAdmin(page, creds);
    await page.goto(TELA);
    await page.getByRole("button", { name: "Criar token" }).click();
    await page.getByLabel("Nome", { exact: true }).fill(TOKEN);
    await page.getByRole("button", { name: /mcp:read/ }).click();

    for (const r of await page.getByRole("radio").all()) await expect(r).not.toBeChecked();
    await expect(page.getByRole("button", { name: "Criar", exact: true })).toBeDisabled();

    await page.getByLabel("Departamentos escolhidos").check();
    await page.getByLabel(SETOR).check();
    await page.getByRole("button", { name: "Criar", exact: true }).click();
    await expect(page.getByText("Token criado")).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Fechar", exact: true }).click();

    const { data, error } = await service
      .from("api_tokens")
      .select("id, department_scope")
      .eq("organization_id", orgId)
      .eq("name", TOKEN)
      .single();
    expect(error).toBeNull();
    expect(data?.department_scope).toBe("departments");
    const { data: vinculos } = await service.from("api_token_departments").select("department_id").eq("api_token_id", data!.id);
    expect((vinculos ?? []).map((v) => v.department_id)).toEqual([setorId]);

    await expect(page.getByRole("row").filter({ hasText: TOKEN }).getByTestId("token-alcance")).toHaveText(SETOR, { timeout: 20_000 });
  });
});
