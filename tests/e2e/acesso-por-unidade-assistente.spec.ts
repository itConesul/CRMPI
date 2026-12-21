/**
 * O assistente de ativação do acesso por unidade, pelo browser (spec 263, PR8).
 *
 * Sem o isolamento por departamento ligado o botão "Ligar" não é oferecido e a tela diz o que falta; a pré-visualização mostra
 * o que mudaria; "Liberar todos os funis atuais aos atendentes atuais" grava no banco; com o isolamento ligado, a estrutura incompleta (D-4: número sem departamento ou funil, departamento sem unidade) impede a ativação, e completa ela liga com confirmação. O service role só prepara o estado inicial, lê o que ficou gravado e restaura.
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";

import { lerCreds, loginComoAdmin, type CredsE2E } from "./helpers/login-admin";

const TELA = "/app/settings/atendimento";
const EVIDENCIA = path.join(process.cwd(), ".superpowers/evidence/acesso-por-unidade-assistente");

let creds: CredsE2E;
let orgId: string;
let service: SupabaseClient;
let settingsOriginal: Record<string, unknown> = {};
// O que o teste cria ou muda na estrutura, para desfazer no afterAll (o banco do e2e é compartilhado pelas specs da parte).
const SUFIXO = Date.now().toString(36);
const criados = { unidade: null as string | null, setorSemUnidade: null as string | null, funil: null as string | null };
let setoresQueGanharamUnidade: string[] = [];
let numerosAntes: Array<{ id: string; department_id: string | null; entry_pipeline_id: string | null }> = [];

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
    for (const n of numerosAntes) {
      await service.from("channel_sessions").update({ department_id: n.department_id, entry_pipeline_id: n.entry_pipeline_id }).eq("id", n.id);
    }
    if (setoresQueGanharamUnidade.length > 0) await service.from("departments").update({ unit_id: null }).in("id", setoresQueGanharamUnidade);
    if (criados.funil) await service.from("crm_pipelines").delete().eq("id", criados.funil);
    if (criados.setorSemUnidade) await service.from("departments").delete().eq("id", criados.setorSemUnidade);
    if (criados.unidade) await service.from("organization_units").delete().eq("id", criados.unidade);
    await service.from("user_pipeline_access").delete().eq("organization_id", orgId);
  });

  test("trava sem isolamento e com a estrutura incompleta; completa, liga com confirmação", async ({ page }) => {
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

    const comIsolamento = { ...(await settings()), department_isolation: { enabled: true } };
    const { error } = await service.from("organizations").update({ settings: comIsolamento }).eq("id", orgId);
    if (error) throw new Error(error.message);
    await page.reload();
    await expect(secao.getByTestId("acesso-por-unidade-falta-isolamento")).toHaveCount(0);
    // Sem pendência de segurança aberta (a última, D-4, fechou na migration 0285), quem trava é a ESTRUTURA. Um departamento sem
    // unidade, criado aqui, tem de aparecer na lista e impedir o "ligar", na tela e na rota.
    await expect(secao.getByTestId("acesso-por-unidade-pendencias")).toHaveCount(0);
    const setorNome = `E2E sem unidade ${SUFIXO}`;
    const { data: setor, error: eSetor } = await service.from("departments").insert({ organization_id: orgId, name: setorNome }).select("id").single();
    if (eSetor) throw new Error(eSetor.message);
    criados.setorSemUnidade = (setor as { id: string }).id;
    await page.reload();
    await expect(secao.getByTestId("acesso-por-unidade-falta-estrutura")).toContainText(setorNome, { timeout: 20_000 });
    await expect(secao.getByTestId("acesso-por-unidade-ligar")).toBeDisabled();
    await page.screenshot({ path: path.join(EVIDENCIA, "02-falta-estrutura.png"), fullPage: true });
    const recusa = await page.request.patch("/api/v1/settings/unit-access", { data: { enabled: true } });
    expect(recusa.status()).toBe(409);
    expect(JSON.stringify(await recusa.json())).toContain("unit_access_requires_structure");

    // Completa a estrutura como o admin faria: todo departamento com unidade, todo número com departamento e funil de entrada.
    const { data: u, error: eU } = await service.from("organization_units").insert({ organization_id: orgId, name: `E2E Unidade ${SUFIXO}` }).select("id").single();
    if (eU) throw new Error(eU.message);
    criados.unidade = (u as { id: string }).id;
    const { data: semUnidade } = await service.from("departments").select("id").eq("organization_id", orgId).is("unit_id", null);
    setoresQueGanharamUnidade = ((semUnidade ?? []) as Array<{ id: string }>).map((d) => d.id).filter((id) => id !== criados.setorSemUnidade);
    await service.from("departments").update({ unit_id: criados.unidade }).eq("organization_id", orgId).is("unit_id", null);
    const { data: numeros } = await service.from("channel_sessions").select("id, department_id, entry_pipeline_id").eq("organization_id", orgId);
    numerosAntes = ((numeros ?? []) as typeof numerosAntes).filter((n) => n.department_id === null || n.entry_pipeline_id === null);
    if (numerosAntes.length > 0) {
      const funilId = crypto.randomUUID();
      const { error: eF } = await service.from("crm_pipelines").insert({ id: funilId, organization_id: orgId, name: `E2E entrada ${SUFIXO}`, slug: `e2e-entrada-${SUFIXO}`, position: 99996, department_id: criados.setorSemUnidade });
      if (eF) throw new Error(eF.message);
      criados.funil = funilId;
      for (const n of numerosAntes) {
        await service.from("channel_sessions").update({ department_id: n.department_id ?? criados.setorSemUnidade, entry_pipeline_id: n.entry_pipeline_id ?? funilId }).eq("id", n.id);
      }
    }

    await page.reload();
    await expect(secao.getByTestId("acesso-por-unidade-falta-estrutura")).toHaveCount(0, { timeout: 20_000 });
    await expect(secao.getByTestId("acesso-por-unidade-ligar")).toBeEnabled();
    await secao.getByTestId("acesso-por-unidade-ligar").click();
    await expect(secao.getByTestId("acesso-por-unidade-confirmacao")).toBeVisible();
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/api/v1/settings/unit-access") && r.request().method() === "PATCH" && r.ok()),
      secao.getByTestId("acesso-por-unidade-confirmar").click(),
    ]);
    await expect(secao.getByTestId("acesso-por-unidade-estado")).toHaveText("Ligado", { timeout: 20_000 });
    await page.screenshot({ path: path.join(EVIDENCIA, "03-ligado.png"), fullPage: true });
    expect(((await settings()).unit_access as { enabled?: boolean } | undefined)?.enabled ?? false).toBe(true);
  });
});
