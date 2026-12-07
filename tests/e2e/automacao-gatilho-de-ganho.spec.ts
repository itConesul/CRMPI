/**
 * Automação disparada pelo GANHO de um negócio — provada pela tela (spec 263, PR0).
 *
 * Até o PR0 o motor de automação não escutava `lead.won`/`lead.lost`/`lead.assigned`: o gatilho nem aparecia na lista
 * e uma regra com ele nunca rodava. Este spec percorre o que um operador faz:
 *   1. cria, em Webhooks › Automações, a regra "Quando um negócio for ganho" → "Adicionar tag";
 *   2. liga a regra (esperando o servidor confirmar, não o pixel);
 *   3. no funil, abre as ações do card e escolhe "Marcar como ganho";
 *   4. drena o `event_log` e confirma, pela aba Atividade, que a regra rodou com Sucesso;
 *   5. relê o BANCO: a tag da regra está no negócio.
 *
 * A ação é "Adicionar tag" e não "Avisar outro sistema (webhook)" de propósito: o webhook de saída barra
 * 127.0.0.1 por SSRF (`vps-webhook-outbound-ssrf.spec.ts`), então um receptor local não prova entrega nenhuma. O CORPO
 * que o webhook entrega para `lead.won` é provado com receptor HTTP real em
 * `tests/invariants/automation-gatilhos-de-desfecho.test.ts`.
 *
 * Pré-requisitos (banco local do baseline, app buildada):
 *   pnpm e2e:env && pnpm e2e:build
 *   pnpm exec playwright test tests/e2e/automacao-gatilho-de-ganho.spec.ts
 */
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

import { expect, test, type Locator, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import { carregarEnvLocal } from "../../scripts/lib/env-de-teste";

const CREDS_PATH = path.join(process.cwd(), ".e2e-creds.json");
const EVIDENCIA =
  process.env.E2E_EVIDENCIA ?? path.join(process.cwd(), ".superpowers/evidence/automacao-gatilho-de-ganho");

interface Creds {
  password: string;
  org_id: string;
  users: Record<string, { email: string }>;
  kanban?: { pipeline_id: string; stage_id: string };
}

function loadCreds(): Creds {
  const lido = (): Creds | null =>
    fs.existsSync(CREDS_PATH) ? (JSON.parse(fs.readFileSync(CREDS_PATH, "utf8")) as Creds) : null;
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
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const SUFIXO = `${Date.now()}`.slice(-7);
const REGRA = `Ganho E2E ${SUFIXO}`;
const NEGOCIO = `Negocio de ganho E2E ${SUFIXO}`;
const TAG = `ganho-e2e-${SUFIXO}`;

function cardOf(locator: Locator): Locator {
  return locator.locator(
    "xpath=ancestor::div[contains(concat(' ', normalize-space(@class), ' '), ' border-border ')][1]",
  );
}

async function captura(page: Page, nome: string): Promise<void> {
  fs.mkdirSync(EVIDENCIA, { recursive: true });
  await page.screenshot({ path: path.join(EVIDENCIA, `${nome}.png`), fullPage: true });
}

async function login(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(creds.password);
  await page.getByRole("button", { name: /entrar/i }).click();
  await page.waitForURL(/\/app\//);
}

test.describe("Gatilho 'Quando um negócio for ganho' — pela tela", () => {
  test.setTimeout(180_000);

  test("regra criada pela tela dispara quando o card é marcado como ganho", async ({ page, request }) => {
    let leadId: string | undefined;
    try {
      // Fixture: o negócio nasce direto no banco (a criação de lead não é o que este spec prova).
      const { data: lead, error } = await admin
        .from("crm_leads")
        .insert({
          organization_id: creds.org_id,
          pipeline_id: creds.kanban!.pipeline_id,
          stage_id: creds.kanban!.stage_id,
          title: NEGOCIO,
          source: "manual",
        } as never)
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
      await page.getByRole("option", { name: "Adicionar tag" }).click();
      await folha.getByPlaceholder("boas-vindas, novo-lead").fill(TAG);
      await captura(page, "01-regra-no-editor");
      await Promise.all([
        page.waitForResponse((r) => r.url().includes("/api/v1/automation-rules") && r.request().method() === "POST"),
        page.getByRole("button", { name: "Criar automação" }).click(),
      ]);

      // 2. liga e espera o SERVIDOR confirmar (a tela marca "Ativa" antes do PATCH voltar)
      await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url().includes("/api/v1/automation-rules") && r.request().method() === "PATCH" && r.status() === 200,
          { timeout: 20_000 },
        ),
        page.getByRole("switch", { name: `Ligar ${REGRA}` }).click(),
      ]);
      await expect(cardOf(page.getByText(REGRA, { exact: true })).getByText("Ativa")).toBeVisible({ timeout: 15_000 });
      // A regra é nova: o aviso "nunca rodou" é só das criadas antes do gatilho funcionar.
      await expect(page.getByTestId("regra-passa-a-rodar")).toHaveCount(0);

      // 3. o ganho, pelo card
      await page.goto(`/app/pipelines/${creds.kanban!.pipeline_id}`);
      const titulo = page.getByText(NEGOCIO, { exact: true });
      await expect(titulo).toBeVisible({ timeout: 15_000 });
      const acoes = page.locator("div.group").filter({ hasText: NEGOCIO }).getByRole("button", { name: "Ações do lead" });
      await acoes.first().click({ force: true });
      await Promise.all([
        page.waitForResponse((r) => /\/api\/v1\/leads\/[^/]+\/win/.test(r.url()) && r.request().method() === "POST"),
        page.getByRole("menuitem", { name: "Marcar como ganho" }).click(),
      ]);
      await captura(page, "02-card-ganho");

      // 4. drena o event_log (quem faz isso em produção é o cron) e confere a aba Atividade
      const segredo = env.INTERNAL_SECRET;
      if (!segredo) throw new Error("INTERNAL_SECRET não encontrado em .env.local");
      const drenar = async (): Promise<void> => {
        const r = await request.post(`/api/v1/cron/event-log-drain`, {
          headers: { Authorization: `Bearer ${segredo}` },
          timeout: 60_000,
        });
        expect(r.ok()).toBeTruthy();
      };
      await page.goto("/app/webhooks");
      await page.getByRole("tab", { name: "Atividade" }).click();
      let apareceu = false;
      for (let tentativa = 0; tentativa < 12; tentativa++) {
        await drenar();
        await page.getByRole("button", { name: "Atualizar" }).click();
        await page.waitForTimeout(1000);
        if ((await page.getByText(REGRA, { exact: true }).count()) > 0) {
          apareceu = true;
          break;
        }
      }
      expect(apareceu, "a regra de ganho não rodou: nada na aba Atividade").toBe(true);
      const execucao = cardOf(page.getByText(REGRA, { exact: true }).first());
      await expect(execucao.getByText(/Sucesso/)).toBeVisible({ timeout: 10_000 });
      await captura(page, "03-atividade-da-regra");

      // 5. o BANCO relido: a tag da regra está no negócio
      const { data: depois } = await admin.from("crm_leads").select("status, tags").eq("id", leadId).single();
      expect((depois as { status: string }).status).toBe("won");
      expect((depois as { tags: string[] }).tags).toContain(TAG);
    } finally {
      await admin.from("automation_rules").delete().eq("name", REGRA);
      if (leadId) await admin.from("crm_leads").delete().eq("id", leadId);
    }
  });
});
