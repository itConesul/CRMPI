/**
 * A passagem do negócio GANHO para outro funil — provada pela tela (spec 263, PR7 / D10).
 *
 *   1. o operador cria, em Webhooks › Automações, "Quando um negócio for ganho" → "Passar o negócio ganho para outro funil"
 *      (origem A, destino B, etapa de B), e liga a regra;
 *   2. no funil A, marca o card como ganho;
 *   3. drena o `event_log` (em produção é o cron) e confere NO BANCO: um card novo em B ligado ao de A (`crm_lead_handoffs`),
 *      o de A segue ganho, e uma atividade em cada um;
 *   4. a regra inversa (B→A) é recusada ao salvar, com a mensagem de ciclo.
 *
 * Pré-requisitos (banco local do baseline, app buildada): pnpm e2e:env && pnpm e2e:build
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import { carregarEnvLocal } from "../../scripts/lib/env-de-teste";

const CREDS_PATH = path.join(process.cwd(), ".e2e-creds.json");
const EVIDENCIA = path.join(process.cwd(), ".superpowers/evidence/passagem-entre-funis");

interface Creds {
  password: string;
  org_id: string;
  users: Record<string, { email: string }>;
  kanban?: { pipeline_id: string; stage_id: string };
}

function loadCreds(): Creds {
  const lido = (): Creds | null => (fs.existsSync(CREDS_PATH) ? (JSON.parse(fs.readFileSync(CREDS_PATH, "utf8")) as Creds) : null);
  let c = lido();
  if (!c?.users?.manager) {
    execFileSync("npx", ["tsx", "scripts/seed-e2e-credentials.ts"], { stdio: "inherit" });
    c = lido();
  }
  if (!c?.kanban?.pipeline_id || !c.kanban.stage_id) {
    execFileSync("npx", ["tsx", "scripts/seed-e2e-kanban.ts"], { stdio: "inherit" });
    c = lido();
  }
  return c as Creds;
}

const creds = loadCreds();
const env = carregarEnvLocal();
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { autoRefreshToken: false, persistSession: false } });

const SUFIXO = `${Date.now()}`.slice(-7);
const REGRA = `Passagem E2E ${SUFIXO}`;
const NEGOCIO = `Negocio de passagem E2E ${SUFIXO}`;
const FUNIL_B = `Funil Destino E2E ${SUFIXO}`;

async function login(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(creds.password);
  await page.getByRole("button", { name: /entrar/i }).click();
  await page.waitForURL(/\/app\//);
}

test.describe("Passagem do negócio ganho entre funis — pela tela", () => {
  test.setTimeout(240_000);

  test("o ganho em A cria o card em B, e a regra inversa é recusada", async ({ page, request }) => {
    let leadId: string | undefined;
    let funilB: string | undefined;
    try {
      const { data: funilA } = await admin.from("crm_pipelines").select("name").eq("id", creds.kanban!.pipeline_id).single();
      const nomeA = (funilA as { name: string }).name;
      funilB = randomUUID();
      expect((await admin.from("crm_pipelines").insert({ id: funilB, organization_id: creds.org_id, name: FUNIL_B, slug: `destino-e2e-${SUFIXO}`, position: 99997 } as never)).error).toBeNull();
      expect((await admin.from("crm_stages").insert({ organization_id: creds.org_id, pipeline_id: funilB, name: "Entrada B", slug: "entrada-b", position: 1 } as never)).error).toBeNull();
      const { data: lead, error } = await admin
        .from("crm_leads")
        .insert({ organization_id: creds.org_id, pipeline_id: creds.kanban!.pipeline_id, stage_id: creds.kanban!.stage_id, title: NEGOCIO, source: "manual" } as never)
        .select("id")
        .single();
      expect(error).toBeNull();
      leadId = (lead as { id: string }).id;

      // 1. a regra, pela tela
      await login(page, creds.users.manager!.email);
      await page.goto("/app/webhooks");
      await page.getByRole("tab", { name: "Automações" }).click();
      await page.getByRole("button", { name: /Nova automação|Criar primeira automação/ }).click();
      const folha = page.getByRole("dialog");
      await folha.locator("#rule-name").fill(REGRA);
      await folha.getByRole("combobox").first().click();
      await page.getByRole("option", { name: "Quando um negócio for ganho" }).click();
      await folha.getByRole("combobox").filter({ hasText: "Adicionar ação" }).click();
      await page.getByRole("option", { name: "Passar o negócio ganho para outro funil" }).click();
      const acao = folha.getByTestId("acao-handoff");
      await acao.getByRole("combobox").nth(0).click();
      await page.getByRole("option", { name: nomeA, exact: true }).click();
      await acao.getByRole("combobox").nth(1).click();
      await page.getByRole("option", { name: FUNIL_B, exact: true }).click();
      await acao.getByRole("combobox").nth(2).click();
      await page.getByRole("option", { name: "Entrada B", exact: true }).click();
      fs.mkdirSync(EVIDENCIA, { recursive: true });
      await page.screenshot({ path: path.join(EVIDENCIA, "01-regra-no-editor.png"), fullPage: true });
      await Promise.all([
        page.waitForResponse((r) => r.url().includes("/api/v1/automation-rules") && r.request().method() === "POST" && r.ok()),
        page.getByRole("button", { name: "Criar automação" }).click(),
      ]);
      await Promise.all([
        page.waitForResponse((r) => r.url().includes("/api/v1/automation-rules") && r.request().method() === "PATCH" && r.status() === 200, { timeout: 20_000 }),
        page.getByRole("switch", { name: `Ligar ${REGRA}` }).click(),
      ]);

      // 2. o ganho, pelo card
      await page.goto(`/app/pipelines/${creds.kanban!.pipeline_id}`);
      await expect(page.getByText(NEGOCIO, { exact: true })).toBeVisible({ timeout: 15_000 });
      const acoes = page.locator("div.group").filter({ hasText: NEGOCIO }).getByRole("button", { name: "Ações do lead" });
      await acoes.first().click({ force: true });
      await Promise.all([
        page.waitForResponse((r) => /\/api\/v1\/leads\/[^/]+\/win/.test(r.url()) && r.request().method() === "POST"),
        page.getByRole("menuitem", { name: "Marcar como ganho" }).click(),
      ]);

      // 3. drena o event_log e confere o BANCO
      const segredo = env.INTERNAL_SECRET;
      if (!segredo) throw new Error("INTERNAL_SECRET não encontrado em .env.local");
      let alvo: string | null = null;
      for (let tentativa = 0; tentativa < 15 && !alvo; tentativa++) {
        const r = await request.post(`/api/v1/cron/event-log-drain`, { headers: { Authorization: `Bearer ${segredo}` }, timeout: 60_000 });
        expect(r.ok()).toBeTruthy();
        const { data } = await admin.from("crm_lead_handoffs").select("target_lead_id").eq("source_lead_id", leadId);
        alvo = (data as Array<{ target_lead_id: string }> | null)?.[0]?.target_lead_id ?? null;
        if (!alvo) await page.waitForTimeout(1000);
      }
      expect(alvo, "a regra de passagem não rodou: nenhum vínculo em crm_lead_handoffs").not.toBeNull();
      const { data: novo } = await admin.from("crm_leads").select("pipeline_id, status, title").eq("id", alvo!).single();
      expect((novo as { pipeline_id: string; status: string }).pipeline_id).toBe(funilB);
      expect((novo as { status: string }).status).toBe("open");
      const { data: origem } = await admin.from("crm_leads").select("status").eq("id", leadId).single();
      expect((origem as { status: string }).status).toBe("won");
      const { data: atividades } = await admin.from("crm_lead_activities").select("type").in("lead_id", [leadId, alvo!]).like("type", "handoff_%");
      expect((atividades as Array<{ type: string }>).map((a) => a.type).sort()).toEqual(["handoff_in", "handoff_out"]);
      await page.goto(`/app/pipelines/${funilB}`);
      await expect(page.getByText(NEGOCIO, { exact: true })).toBeVisible({ timeout: 15_000 });
      await page.screenshot({ path: path.join(EVIDENCIA, "02-card-em-b.png"), fullPage: true });

      // 4. a regra inversa fecha ciclo e é recusada, com a mensagem legível
      const resp = await page.request.post("/api/v1/automation-rules", {
        data: {
          name: `${REGRA} inversa`,
          trigger_event: "lead.won",
          conditions: [],
          actions: [{ type: "handoff_to_pipeline", config: { source_pipeline_id: funilB, pipeline_id: creds.kanban!.pipeline_id, stage_id: creds.kanban!.stage_id, owner: "none" } }],
        },
      });
      expect(resp.status()).toBe(422);
      expect((await resp.json()).error.code).toBe("handoff_cycle");
    } finally {
      await admin.from("automation_rules").delete().like("name", `${REGRA}%`);
      if (leadId) {
        await admin.from("crm_lead_handoffs").delete().eq("source_lead_id", leadId);
        await admin.from("crm_leads").delete().eq("pipeline_id", funilB ?? "00000000-0000-0000-0000-000000000000");
        await admin.from("crm_leads").delete().eq("id", leadId);
      }
      if (funilB) {
        await admin.from("crm_stages").delete().eq("pipeline_id", funilB);
        await admin.from("crm_pipelines").delete().eq("id", funilB);
      }
    }
  });
});
