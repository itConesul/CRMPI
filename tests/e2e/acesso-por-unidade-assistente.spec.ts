/**
 * O assistente de ativação do acesso por unidade, pelo browser (spec 263, PR8).
 *
 * Sem o isolamento por departamento ligado o botão "Ligar" não é oferecido e a tela diz o que falta; a pré-visualização mostra
 * o que mudaria; "Liberar todos os funis atuais aos atendentes atuais" grava no banco; com o isolamento ligado, "Ligar" pede
 * confirmação e liga; "Desligar" desliga. O service role só prepara o estado inicial, lê o que ficou gravado e restaura.
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

import { PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO } from "../../lib/visibilidade/pendencias-ativacao";
import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";

import { lerCreds, loginComoAdmin, type CredsE2E } from "./helpers/login-admin";

const TELA = "/app/settings/atendimento";
const EVIDENCIA = path.join(process.cwd(), ".superpowers/evidence/acesso-por-unidade-assistente");

let creds: CredsE2E;
let orgId: string;
let service: SupabaseClient;
let settingsOriginal: Record<string, unknown> = {};

async function settings(): Promise<Record<string, unknown>> {
  const { data, error } = await service.from("organizations").select("settings").eq("id", orgId).single();
  if (error) throw new Error(error.message);
  return ((data as { settings: Record<string, unknown> | null }).settings ?? {}) as Record<string, unknown>;
}

test.describe("assistente de acesso por unidade", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });

  test.beforeAll(async () => {
    creds = lerCreds();
    orgId = (JSON.parse(fs.readFileSync(path.join(process.cwd(), ".e2e-creds.json"), "utf8")) as { org_id: string }).org_id;
    const c = credenciaisSupabaseDeTeste();
    service = createClient(c.url, c.serviceRole, { auth: { persistSession: false } });
    settingsOriginal = await settings();
    const limpo = { ...settingsOriginal };
    delete limpo.unit_access;
    delete limpo.department_isolation;
    await service.from("organizations").update({ settings: limpo }).eq("id", orgId);
  });

  test.afterAll(async () => {
    await service.from("organizations").update({ settings: settingsOriginal }).eq("id", orgId);
    await service.from("user_pipeline_access").delete().eq("organization_id", orgId);
  });

  test("sem o isolamento não liga; libera todos; com o isolamento, as pendências de segurança travam o ligar; desligar é sempre permitido", async ({ page }) => {
    await loginComoAdmin(page, creds);
    await page.goto(TELA);
    const secao = page.getByTestId("acesso-por-unidade");
    await expect(secao).toBeVisible({ timeout: 30_000 });
    await expect(secao.getByTestId("acesso-por-unidade-estado")).toHaveText("Desligado");
    await expect(secao.getByTestId("acesso-por-unidade-falta-isolamento")).toBeVisible();
    await expect(secao.getByTestId("acesso-por-unidade-ligar")).toBeDisabled();
    await expect(secao.getByTestId("acesso-por-unidade-previa")).toBeVisible();
    fs.mkdirSync(EVIDENCIA, { recursive: true });
    await page.screenshot({ path: path.join(EVIDENCIA, "01-previa-sem-isolamento.png"), fullPage: true });

    // o atalho explícito
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/v1/settings/unit-access/grant-all") && r.request().method() === "POST" && r.ok()),
      secao.getByTestId("acesso-por-unidade-liberar-todos").click(),
    ]);
    const { count } = await service.from("user_pipeline_access").select("user_id", { count: "exact", head: true }).eq("organization_id", orgId);
    expect(count ?? 0).toBeGreaterThan(0);
    await expect(secao.getByTestId("previa-sem-funil")).toContainText(/^0 de /, { timeout: 20_000 });

    // com o isolamento por departamento ligado, o botão AINDA não é oferecido: as pendências de segurança do 04-tarefas.md
    // (lib/visibilidade/pendencias-ativacao.ts) travam a ativação, e a tela diz quais são.
    const comIsolamento = { ...(await settings()), department_isolation: { enabled: true } };
    await service.from("organizations").update({ settings: comIsolamento }).eq("id", orgId);
    await page.reload();
    await expect(secao.getByTestId("acesso-por-unidade-falta-isolamento")).toHaveCount(0);
    await expect(secao.getByTestId("acesso-por-unidade-pendencias")).toBeVisible({ timeout: 20_000 });
    await expect(secao.locator('[data-testid^="pendencia-"]')).toHaveCount(PENDENCIAS_QUE_BLOQUEIAM_A_ATIVACAO.length);
    await expect(secao.getByTestId("acesso-por-unidade-ligar")).toBeDisabled();
    await page.screenshot({ path: path.join(EVIDENCIA, "02-travado-por-pendencias.png"), fullPage: true });

    // e o servidor recusa, mesmo para quem pule a tela
    const recusa = await page.request.patch("/api/v1/settings/unit-access", { data: { enabled: true } });
    expect(recusa.status()).toBe(409);
    expect((await recusa.json()).error.code).toBe("unit_access_blocked_by_pending_security");
    expect(((await settings()).unit_access as { enabled?: boolean } | undefined)?.enabled ?? false).toBe(false);

    // organização que JÁ estava ligada (antes da trava) continua podendo desligar: desligar é sempre permitido
    await service
      .from("organizations")
      .update({ settings: { ...(await settings()), unit_access: { enabled: true } } })
      .eq("id", orgId);
    await page.reload();
    await expect(secao.getByTestId("acesso-por-unidade-estado")).toHaveText("Ligado", { timeout: 20_000 });
    await expect(secao.getByTestId("acesso-por-unidade-pendencias")).toHaveCount(0);
    await page.screenshot({ path: path.join(EVIDENCIA, "03-ligado-antes-da-trava.png"), fullPage: true });

    // e desliga
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/v1/settings/unit-access") && r.request().method() === "PATCH" && r.ok()),
      secao.getByRole("button", { name: "Desligar acesso por unidade" }).click(),
    ]);
    await expect(secao.getByTestId("acesso-por-unidade-estado")).toHaveText("Desligado", { timeout: 20_000 });
    expect(((await settings()).unit_access as { enabled?: boolean } | undefined)?.enabled).toBe(false);
  });
});
