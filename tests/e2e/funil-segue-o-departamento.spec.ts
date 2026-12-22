/**
 * FUNIL SEGUE O DEPARTAMENTO, PELA TELA (migration 0286; regra do dono, 2026-12-22).
 *
 * Com o isolamento por departamento ligado, o atendente vê na tela de Funis só os funis do seu departamento e os sem
 * departamento; o funil do outro departamento não aparece, nem pelo link direto. O gerente vê todos. Organização própria
 * (helpers/duas-equipes): ligar o isolamento na organização da suíte mudaria o que as outras specs enxergam.
 */
import * as path from "node:path";

import { expect, test } from "@playwright/test";

import { desmontarEquipes, entrar, montarEquipes, type Equipes } from "./helpers/duas-equipes";

const EVIDENCIA = path.join(process.cwd(), ".superpowers/evidence/funil-segue-o-departamento");

test.describe("funil segue o departamento (0286)", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });

  let eq: Equipes;
  const nome = { suporte: "", comercial: "", aberto: "" };
  let idComercial = "";

  test.beforeAll(async () => {
    eq = await montarEquipes("funil-depto");
    nome.suporte = `Funil Suporte ${eq.rodada}`;
    nome.comercial = `Funil Comercial ${eq.rodada}`;
    nome.aberto = `Funil Aberto ${eq.rodada}`;
    const funil = async (name: string, slug: string, departmentId: string | null) => {
      const { data, error } = await eq.admin
        .from("crm_pipelines")
        .insert({ organization_id: eq.orgId, name, slug, department_id: departmentId } as never)
        .select("id")
        .single();
      if (error) throw new Error(`crm_pipelines: ${error.message}`);
      return (data as { id: string }).id;
    };
    await funil(nome.suporte, "funil-suporte", eq.setor.suporte);
    idComercial = await funil(nome.comercial, "funil-comercial", eq.setor.comercial);
    await funil(nome.aberto, "funil-aberto", null);
  });

  test.afterAll(async () => {
    await desmontarEquipes(eq);
  });

  test("atendente do Suporte vê o funil do Suporte e o sem departamento, nunca o do Comercial", async ({ page }) => {
    await entrar(page, eq, "suporte");
    await page.goto("/app/kanban");
    await expect(page.getByText(nome.suporte)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(nome.aberto)).toBeVisible();
    await expect(page.getByText(nome.comercial)).toHaveCount(0);
    await page.screenshot({ path: path.join(EVIDENCIA, "atendente-suporte.png"), fullPage: true });
  });

  test("o link direto para o funil do Comercial não mostra o funil", async ({ page }) => {
    await entrar(page, eq, "suporte");
    await page.goto(`/app/pipelines/${idComercial}`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByText(nome.comercial)).toHaveCount(0);
    await page.screenshot({ path: path.join(EVIDENCIA, "link-direto.png"), fullPage: true });
  });

  test("o gerente vê os três funis", async ({ page }) => {
    await entrar(page, eq, "gerente");
    await page.goto("/app/kanban");
    for (const n of [nome.suporte, nome.comercial, nome.aberto]) await expect(page.getByText(n)).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: path.join(EVIDENCIA, "gerente.png"), fullPage: true });
  });
});
