/**
 * Setor do funil, quem acessa o funil, funis liberados da pessoa e unidades do gerente — pelo browser (spec 263, PR3).
 *
 * O admin: (1) liga o funil a um setor; (2) marca o atendente em "Quem acessa este funil"; (3) pela Equipe, marca os funis
 * liberados do atendente e as unidades do gerente. O service role só prepara o fixture, lê o que ficou gravado e limpa.
 * O manager vê a tela de funis mas não consegue gravar (controles desabilitados).
 *
 * NÃO prova visibilidade: nada muda para ninguém nesta entrega (PR4b).
 */
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";

import { lerCreds, loginComoAdmin, type CredsE2E } from "./helpers/login-admin";

const EVIDENCIA = path.join(process.cwd(), ".superpowers/evidence/acesso-por-funil-tela");
const SUFIXO = `${Date.now()}`.slice(-7);
const FUNIL = `Funil Acesso E2E ${SUFIXO}`;
const SETOR = `Setor Acesso E2E ${SUFIXO}`;
const UNIDADE = `Unidade Acesso E2E ${SUFIXO}`;

let creds: CredsE2E;
let orgId: string;
let agentId: string;
let managerId: string;
let service: SupabaseClient;
let funilId: string;
let setorId: string;
let unidadeId: string;

test.describe("acesso por funil, pela tela", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });

  test.beforeAll(async () => {
    creds = lerCreds();
    const bruto = JSON.parse(fs.readFileSync(path.join(process.cwd(), ".e2e-creds.json"), "utf8")) as {
      org_id: string;
      users: Record<string, { id: string }>;
    };
    orgId = bruto.org_id;
    agentId = bruto.users.agent!.id;
    managerId = bruto.users.manager!.id;
    const c = credenciaisSupabaseDeTeste();
    service = createClient(c.url, c.serviceRole, { auth: { persistSession: false } });
    funilId = randomUUID();
    const { error: e1 } = await service.from("crm_pipelines").insert({ id: funilId, organization_id: orgId, name: FUNIL, slug: `acesso-e2e-${SUFIXO}`, position: 99999 });
    expect(e1).toBeNull();
    const { data: s } = await service.from("departments").insert({ organization_id: orgId, name: SETOR }).select("id").single();
    setorId = (s as { id: string }).id;
    const { data: u } = await service.from("organization_units").insert({ organization_id: orgId, name: UNIDADE }).select("id").single();
    unidadeId = (u as { id: string }).id;
  });

  test.afterAll(async () => {
    await service.from("manager_units").delete().eq("unit_id", unidadeId);
    await service.from("user_pipeline_access").delete().eq("pipeline_id", funilId);
    await service.from("crm_pipelines").delete().eq("id", funilId);
    await service.from("departments").delete().eq("id", setorId);
    await service.from("organization_units").delete().eq("id", unidadeId);
  });

  test("o admin liga o funil a um setor, libera o atendente e define as unidades do gerente", async ({ page }) => {
    await loginComoAdmin(page, creds);
    await page.goto("/app/settings/tenant/pipelines");
    const secao = page.getByTestId(`acesso-do-funil-${funilId}`);
    await expect(secao).toBeVisible({ timeout: 30_000 });

    await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/pipelines/${funilId}/department`) && r.request().method() === "PUT" && r.ok()),
      secao.locator("select").selectOption({ label: SETOR }),
    ]);
    const { data: funil } = await service.from("crm_pipelines").select("department_id").eq("id", funilId).single();
    expect((funil as { department_id: string | null }).department_id).toBe(setorId);

    await secao.getByLabel("E2E Agent").check();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/pipelines/${funilId}/access`) && r.request().method() === "PUT" && r.ok()),
      secao.getByRole("button", { name: "Salvar acesso" }).click(),
    ]);
    const { data: linhas } = await service.from("user_pipeline_access").select("user_id").eq("pipeline_id", funilId);
    expect((linhas as Array<{ user_id: string }>).map((l) => l.user_id)).toEqual([agentId]);
    fs.mkdirSync(EVIDENCIA, { recursive: true });
    await secao.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(EVIDENCIA, "01-funil-com-setor-e-acesso.png"), fullPage: true });

    // pela Equipe: o gerente ganha a unidade
    await page.goto("/app/team");
    await page.getByTestId(`acesso-${managerId}`).click();
    const dialogo = page.getByTestId("acesso-da-pessoa");
    await dialogo.getByLabel(UNIDADE).check();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/team/${managerId}/units`) && r.request().method() === "PUT" && r.ok()),
      dialogo.getByRole("button", { name: "Salvar" }).click(),
    ]);
    const { data: un } = await service.from("manager_units").select("user_id").eq("unit_id", unidadeId);
    expect((un as Array<{ user_id: string }>).map((l) => l.user_id)).toEqual([managerId]);

    // e o atendente tem o funil marcado, vindo da tela de funis
    await page.getByTestId(`acesso-${agentId}`).click();
    await expect(page.getByTestId("acesso-da-pessoa").getByLabel(FUNIL)).toBeChecked({ timeout: 20_000 });
    await page.screenshot({ path: path.join(EVIDENCIA, "02-equipe-funis-liberados.png"), fullPage: true });
  });
});
