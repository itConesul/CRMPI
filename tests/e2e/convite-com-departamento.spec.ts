/**
 * CONVITE COM DEPARTAMENTO, PELA TELA (regra do piloto, 2026-12-22).
 *
 * O admin marca o departamento na tela de convite; quem aceita já entra nele e, com o isolamento ligado, vê o funil do seu
 * departamento e não o do outro. Organização própria (helpers/duas-equipes), com um admin criado aqui para convidar.
 */
import * as path from "node:path";
import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { desmontarEquipes, montarEquipes, type Equipes } from "./helpers/duas-equipes";

const EVIDENCIA = path.join(process.cwd(), ".superpowers/evidence/convite-com-departamento");

async function entrarCom(page: import("@playwright/test").Page, email: string, senha: string): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(senha);
  await page.getByRole("button", { name: /entrar/i }).click();
}

test.describe("convite com departamento", () => {
  test.describe.configure({ mode: "serial", timeout: 240_000 });

  let eq: Equipes;
  let emailAdmin = "";
  let emailConvidado = "";
  let idConvidado = "";
  const nome = { suporte: "", comercial: "" };

  test.beforeAll(async () => {
    eq = await montarEquipes("convite-depto");
    emailAdmin = `eq-${eq.rodada}-admin@deskcomm.test`;
    emailConvidado = `eq-${eq.rodada}-novo-${randomUUID().slice(0, 4)}@deskcomm.test`;
    for (const email of [emailAdmin, emailConvidado]) {
      const { data, error } = await eq.admin.auth.admin.createUser({ email, password: eq.senha, email_confirm: true });
      if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
      eq.usuarios.push(data.user.id);
      if (email === emailAdmin) {
        const { error: e } = await eq.admin.from("user_organizations").insert({
          user_id: data.user.id, organization_id: eq.orgId, role: "admin", accepted_at: new Date().toISOString(),
        } as never);
        if (e) throw new Error(e.message);
      } else idConvidado = data.user.id;
    }
    nome.suporte = `Funil Suporte ${eq.rodada}`;
    nome.comercial = `Funil Comercial ${eq.rodada}`;
    for (const [n, slug, d] of [[nome.suporte, "suporte", eq.setor.suporte], [nome.comercial, "comercial", eq.setor.comercial]] as const) {
      const { error } = await eq.admin.from("crm_pipelines").insert({ organization_id: eq.orgId, name: n, slug, department_id: d } as never);
      if (error) throw new Error(error.message);
    }
  });

  test.afterAll(async () => {
    await desmontarEquipes(eq);
  });

  test("admin convida marcando Suporte; quem aceita entra no Suporte e vê só o funil dele", async ({ browser }) => {
    const ctxAdmin = await browser.newContext({ locale: "pt-BR" });
    const pa = await ctxAdmin.newPage();
    await entrarCom(pa, emailAdmin, eq.senha);
    await pa.waitForURL(/\/app\//);
    await pa.goto("/app/team/invite");
    await pa.locator("#emails").fill(emailConvidado);
    const caixa = pa.getByTestId("convite-departamentos");
    await expect(caixa.getByText("Suporte")).toBeVisible({ timeout: 20_000 });
    await expect(pa.getByTestId("convite-sem-departamento")).toBeVisible();
    await caixa.getByLabel("Suporte").check();
    await expect(pa.getByTestId("convite-sem-departamento")).toHaveCount(0);
    await pa.screenshot({ path: path.join(EVIDENCIA, "convite.png"), fullPage: true });
    await pa.getByRole("button", { name: /Enviar convites/i }).click();
    const link = (await pa.locator("code", { hasText: "/team/accept-invite/" }).first().textContent({ timeout: 20_000 }))!.trim();
    await ctxAdmin.close();

    const ctx = await browser.newContext({ locale: "pt-BR" });
    const p = await ctx.newPage();
    await entrarCom(p, emailConvidado, eq.senha);
    await expect.poll(async () => (await ctx.cookies()).some((c) => c.name.startsWith("sb-")), { timeout: 40_000 }).toBe(true);
    await p.goto(new URL(link).pathname);
    await p.getByRole("button", { name: /Aceitar convite/i }).click();
    await p.waitForURL(/\/app\//, { timeout: 40_000 });

    const { data: membros } = await eq.admin.from("department_members").select("department_id").eq("user_id", idConvidado);
    expect((membros ?? []).map((m) => (m as { department_id: string }).department_id)).toEqual([eq.setor.suporte]);

    await p.goto("/app/kanban");
    await expect(p.getByText(nome.suporte)).toBeVisible({ timeout: 20_000 });
    await expect(p.getByText(nome.comercial)).toHaveCount(0);
    await p.screenshot({ path: path.join(EVIDENCIA, "convidado-no-suporte.png"), fullPage: true });
    await ctx.close();
  });
});
