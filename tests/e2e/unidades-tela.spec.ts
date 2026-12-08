/**
 * A seção UNIDADES em Configurações › Atendimento, pelo browser (spec 263, PR1).
 *
 * admin cria a unidade → liga um setor a ela → tenta apagar a unidade COM setor (recusa, e a unidade fica) → tira o
 * setor da unidade → apaga a unidade; o manager vê a unidade e não vê o botão de criar. O service role só LÊ o que ficou
 * gravado e limpa o que o teste criou.
 *
 * NÃO prova visibilidade: esta entrega não muda quem vê o quê (isso é o PR4b, atrás do interruptor).
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";
import { abrirAtendimento } from "./helpers/atendimento";

import { lerCreds, loginComoAdmin, type CredsE2E } from "./helpers/login-admin";

const EVIDENCIA = path.join(process.cwd(), ".superpowers/evidence/unidades-tela");
const SUFIXO = `${Date.now()}`.slice(-7);
const UNIDADE = `Unidade E2E ${SUFIXO}`;
const SETOR = `Setor E2E ${SUFIXO}`;

let creds: CredsE2E;
let orgId: string;
let service: SupabaseClient;

async function unidadeDoTeste(): Promise<{ id: string } | null> {
  const { data, error } = await service.from("organization_units").select("id").eq("organization_id", orgId).eq("name", UNIDADE);
  if (error) throw new Error(error.message);
  return (data?.[0] as { id: string } | undefined) ?? null;
}

async function unidadeDoSetor(): Promise<string | null> {
  const { data, error } = await service.from("departments").select("unit_id").eq("organization_id", orgId).eq("name", SETOR).single();
  if (error) throw new Error(error.message);
  return (data as { unit_id: string | null }).unit_id;
}

test.describe("tela de unidades", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });

  test.beforeAll(async () => {
    creds = lerCreds();
    orgId = (JSON.parse(fs.readFileSync(path.join(process.cwd(), ".e2e-creds.json"), "utf8")) as { org_id: string }).org_id;
    const c = credenciaisSupabaseDeTeste();
    service = createClient(c.url, c.serviceRole, { auth: { persistSession: false } });
    const { error } = await service.from("departments").insert({ organization_id: orgId, name: SETOR });
    expect(error).toBeNull();
  });

  test.afterAll(async () => {
    // Primeiro o setor (a FK da unidade é NO ACTION), depois a unidade.
    await service.from("departments").delete().eq("organization_id", orgId).eq("name", SETOR);
    await service.from("organization_units").delete().eq("organization_id", orgId).eq("name", UNIDADE);
  });

  test("o admin cria a unidade, liga o setor, é impedido de apagar com setor dentro, e apaga depois de tirá-lo", async ({ page }) => {
    await loginComoAdmin(page, creds);
    await abrirAtendimento(page);
    const secao = page.getByTestId("secao-unidades");
    await expect(secao).toBeVisible({ timeout: 30_000 });

    // A seção fica visível (HTML do servidor) antes de o React assumir o campo: um `fill` nesse intervalo
    // é apagado e o botão nunca habilita. Repete o preenchimento até o botão enxergar o nome.
    await expect(async () => {
      await secao.getByTestId("unidade-nova").fill(UNIDADE);
      await expect(secao.getByTestId("unidade-criar")).toBeEnabled({ timeout: 1_000 });
    }).toPass({ timeout: 30_000 });
    await secao.getByTestId("unidade-criar").click();
    const cartao = secao.getByTestId(`unidade-${UNIDADE}`);
    await expect(cartao).toBeVisible({ timeout: 20_000 });
    await expect(cartao.getByTestId("unidade-departamentos")).toHaveText("0");
    expect(await unidadeDoTeste()).not.toBeNull();

    // liga o setor à unidade, pelo seletor do próprio setor
    const setor = page.getByTestId(`departamento-${SETOR}`);
    await expect(setor).toBeVisible({ timeout: 20_000 });
    await Promise.all([
      page.waitForResponse((r) => /\/api\/v1\/departments\/[^/]+$/.test(r.url()) && r.request().method() === "PATCH" && r.ok()),
      setor.getByTestId("departamento-unidade").selectOption({ label: UNIDADE }),
    ]);
    expect(await unidadeDoSetor()).toBe((await unidadeDoTeste())!.id);
    await expect(cartao.getByTestId("unidade-departamentos")).toHaveText("1", { timeout: 20_000 });
    fs.mkdirSync(EVIDENCIA, { recursive: true });
    await page.screenshot({ path: path.join(EVIDENCIA, "01-setor-na-unidade.png"), fullPage: true });

    // apagar com setor dentro: recusado, a unidade fica
    await cartao.getByRole("button", { name: "Apagar", exact: true }).click();
    await cartao.getByTestId("unidade-confirmar-apagar").click();
    await expect(page.getByText(/A unidade tem departamentos/)).toBeVisible({ timeout: 20_000 });
    expect(await unidadeDoTeste()).not.toBeNull();

    // tira o setor da unidade (ato explícito) e apaga
    await Promise.all([
      page.waitForResponse((r) => /\/api\/v1\/departments\/[^/]+$/.test(r.url()) && r.request().method() === "PATCH" && r.ok()),
      setor.getByTestId("departamento-unidade").selectOption({ label: "Sem unidade" }),
    ]);
    expect(await unidadeDoSetor()).toBeNull();
    await expect(cartao.getByTestId("unidade-departamentos")).toHaveText("0", { timeout: 20_000 });
    await cartao.getByTestId("unidade-confirmar-apagar").click();
    await expect(cartao).toHaveCount(0, { timeout: 20_000 });
    expect(await unidadeDoTeste()).toBeNull();
  });

  test("o manager vê as unidades mas não cria, renomeia nem apaga", async ({ page }) => {
    const { error } = await service.from("organization_units").insert({ organization_id: orgId, name: UNIDADE });
    expect(error).toBeNull();

    await page.goto("/login");
    await page.locator("#email").fill(creds.users.manager!.email);
    await page.locator("#password").fill(creds.password);
    await page.getByRole("button", { name: /entrar/i }).click();
    await page.waitForURL(/\/app/, { timeout: 60_000 });
    await abrirAtendimento(page);

    const cartao = page.getByTestId(`unidade-${UNIDADE}`);
    await expect(cartao).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("unidade-criar")).toHaveCount(0);
    await expect(cartao.getByRole("button", { name: "Apagar", exact: true })).toHaveCount(0);
    await expect(cartao.getByRole("button", { name: "Renomear", exact: true })).toHaveCount(0);
  });
});
