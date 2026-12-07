/**
 * A seção DEPARTAMENTOS em Configurações › Atendimento, pelo browser (PRD-01 / #67, T6).
 *
 * admin cria o setor → define quem atende → renomeia → apaga; o manager só define pessoas. O service role só LÊ
 * o que ficou gravado e limpa o que o teste criou.
 *
 * NÃO prova o isolamento (RLS, T4b) nem a movimentação de conversas pela tela (o corpo enviado é provado no
 * unitário da seção; a rota, no unitário dela).
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";
import { abrirAtendimento } from "./helpers/atendimento";

import { lerCreds, loginComoAdmin, type CredsE2E } from "./helpers/login-admin";

const EVIDENCIA = path.join(process.cwd(), ".superpowers/evidence/departamentos-tela");
const NOME = `Comercial ${Date.now()}`;
const NOVO_NOME = `${NOME} B`;

let creds: CredsE2E;
let orgId: string;
let service: SupabaseClient;

async function setoresDoTeste(): Promise<Array<{ id: string; name: string }>> {
  const { data, error } = await service
    .from("departments")
    .select("id, name")
    .eq("organization_id", orgId)
    .like("name", `${NOME}%`);
  if (error) throw new Error(error.message);
  return (data ?? []) as Array<{ id: string; name: string }>;
}

async function pessoasDoSetor(id: string): Promise<number> {
  const { data, error } = await service.from("department_members").select("user_id").eq("department_id", id);
  if (error) throw new Error(error.message);
  return data?.length ?? 0;
}

test.describe("tela de departamentos", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });

  test.beforeAll(() => {
    creds = lerCreds();
    orgId = (JSON.parse(fs.readFileSync(path.join(process.cwd(), ".e2e-creds.json"), "utf8")) as { org_id: string }).org_id;
    const c = credenciaisSupabaseDeTeste();
    service = createClient(c.url, c.serviceRole, { auth: { persistSession: false } });
  });

  test.afterAll(async () => {
    await service.from("departments").delete().eq("organization_id", orgId).like("name", `${NOME}%`);
  });

  test("o admin cria, define pessoas, renomeia e apaga", async ({ page }) => {
    await loginComoAdmin(page, creds);
    await abrirAtendimento(page);
    const secao = page.getByTestId("secao-departamentos");
    await expect(secao).toBeVisible({ timeout: 30_000 });

    await secao.getByTestId("departamento-novo").fill(NOME);
    await secao.getByTestId("departamento-criar").click();
    const cartao = secao.getByTestId(`departamento-${NOME}`);
    await expect(cartao).toBeVisible({ timeout: 20_000 });
    await expect(cartao.getByTestId("departamento-conversas")).toHaveText("0");
    const [criado] = await setoresDoTeste();
    expect(criado?.name).toBe(NOME);

    await cartao.getByRole("button", { name: "Pessoas", exact: true }).click();
    await cartao.getByRole("checkbox").first().check();
    await cartao.getByRole("button", { name: "Salvar pessoas" }).click();
    await expect(page.getByText("Pessoas do setor salvas.")).toBeVisible({ timeout: 20_000 });
    expect(await pessoasDoSetor(criado!.id)).toBe(1);
    fs.mkdirSync(EVIDENCIA, { recursive: true });
    await page.screenshot({ path: path.join(EVIDENCIA, "01-setor-com-pessoa.png"), fullPage: true });

    await cartao.getByRole("button", { name: "Renomear", exact: true }).click();
    await cartao.getByLabel("Novo nome do setor").fill(NOVO_NOME);
    await cartao.getByRole("button", { name: "Salvar nome" }).click();
    const renomeado = secao.getByTestId(`departamento-${NOVO_NOME}`);
    await expect(renomeado).toBeVisible({ timeout: 20_000 });

    await renomeado.getByRole("button", { name: "Apagar", exact: true }).click();
    await renomeado.getByTestId("departamento-confirmar-apagar").click();
    await expect(renomeado).toHaveCount(0, { timeout: 20_000 });
    expect(await setoresDoTeste()).toEqual([]);
  });

  test("o admin liga o isolamento depois de confirmar, e desliga; o banco acompanha", async ({ page }) => {
    const ligado = async () => {
      const { data, error } = await service.from("organizations").select("settings").eq("id", orgId).single();
      if (error) throw new Error(error.message);
      return (data.settings as { department_isolation?: { enabled?: boolean } } | null)?.department_isolation?.enabled === true;
    };
    await loginComoAdmin(page, creds);
    await abrirAtendimento(page);
    const cartao = page.getByTestId("isolamento");
    await expect(cartao.getByTestId("isolamento-estado")).toHaveText("Desligado", { timeout: 30_000 });
    try {
      await cartao.getByRole("button", { name: "Ligar isolamento" }).click();
      await expect(cartao.getByTestId("isolamento-tokens")).toBeVisible();
      expect(await ligado()).toBe(false);
      await cartao.getByTestId("isolamento-confirmar").click();
      await expect(cartao.getByTestId("isolamento-estado")).toHaveText("Ligado", { timeout: 20_000 });
      expect(await ligado()).toBe(true);
      fs.mkdirSync(EVIDENCIA, { recursive: true });
      await page.screenshot({ path: path.join(EVIDENCIA, "02-isolamento-ligado.png"), fullPage: true });
    } finally {
      // As outras specs do job dependem do isolamento desligado.
      if (await ligado()) await cartao.getByRole("button", { name: "Desligar isolamento" }).click();
    }
    await expect(cartao.getByTestId("isolamento-estado")).toHaveText("Desligado", { timeout: 20_000 });
    expect(await ligado()).toBe(false);
  });

  test("o manager não cria nem apaga, só define pessoas", async ({ page }) => {
    const { error } = await service.from("departments").insert({ organization_id: orgId, name: NOME });
    expect(error).toBeNull();

    await page.goto("/login");
    await page.locator("#email").fill(creds.users.manager!.email);
    await page.locator("#password").fill(creds.password);
    await page.getByRole("button", { name: /entrar/i }).click();
    await page.waitForURL(/\/app/, { timeout: 60_000 });
    await abrirAtendimento(page);

    const cartao = page.getByTestId(`departamento-${NOME}`);
    await expect(cartao).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("departamento-criar")).toHaveCount(0);
    await expect(page.getByTestId("isolamento")).toHaveCount(0);
    await expect(cartao.getByRole("button", { name: "Apagar", exact: true })).toHaveCount(0);
    await expect(cartao.getByRole("button", { name: "Pessoas", exact: true })).toBeVisible();
  });
});
