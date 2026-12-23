/**
 * O departamento do NÚMERO, pelo browser (spec 263, PR2 / #135).
 *
 * admin abre Conexões, escolhe o departamento no cartão do número, e o banco guarda; uma conversa que nasce depois
 * (mesma função que a ingestão do WhatsApp usa) herda o departamento; trocar o departamento do número NÃO move a
 * conversa que já existe; "Sem departamento" desliga. O service role só prepara o fixture, lê e limpa.
 */
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";

import { lerCreds, loginComoAdmin, type CredsE2E } from "./helpers/login-admin";

const EVIDENCIA = path.join(process.cwd(), ".superpowers/evidence/numero-departamento-tela");
const SUFIXO = `${Date.now()}`.slice(-7);
const CANAL = `Canal Setor E2E ${SUFIXO}`;
const SETOR_1 = `Comercial E2E ${SUFIXO}`;
const SETOR_2 = `Cobranca E2E ${SUFIXO}`;

let creds: CredsE2E;
let orgId: string;
let service: SupabaseClient;
let canalId: string;
const setores: Record<string, string> = {};
const contatos: string[] = [];
const FUNIL = `Funil Entrada E2E ${SUFIXO}`;
let funilId = "";

async function setorDoCanal(): Promise<string | null> {
  const { data, error } = await service.from("channel_sessions").select("department_id").eq("id", canalId).single();
  if (error) throw new Error(error.message);
  return (data as { department_id: string | null }).department_id;
}

async function novaConversa(): Promise<{ id: string; setor: string | null }> {
  const contato = randomUUID();
  contatos.push(contato);
  const { error: e1 } = await service.from("contacts").insert({ id: contato, organization_id: orgId, display_name: `Cliente ${SUFIXO}` });
  expect(e1).toBeNull();
  const { data: id, error } = await service.rpc("fn_upsert_wa_conversation", { p_org: orgId, p_contact: contato, p_session: canalId });
  expect(error).toBeNull();
  const { data } = await service.from("conversations").select("department_id").eq("id", id as string).single();
  return { id: id as string, setor: (data as { department_id: string | null }).department_id };
}

test.describe("departamento do número", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });

  test.beforeAll(async () => {
    creds = lerCreds();
    orgId = (JSON.parse(fs.readFileSync(path.join(process.cwd(), ".e2e-creds.json"), "utf8")) as { org_id: string }).org_id;
    const c = credenciaisSupabaseDeTeste();
    service = createClient(c.url, c.serviceRole, { auth: { persistSession: false } });
    for (const nome of [SETOR_1, SETOR_2]) {
      const { data, error } = await service.from("departments").insert({ organization_id: orgId, name: nome }).select("id").single();
      expect(error).toBeNull();
      setores[nome] = (data as { id: string }).id;
    }
    const { data, error } = await service
      .from("channel_sessions")
      .insert({
        organization_id: orgId,
        waha_session_name: `setor-e2e-${randomUUID()}`,
        display_name: CANAL,
        status: "STOPPED",
        webhook_secret_encrypted: "\\x00",
      })
      .select("id")
      .single();
    expect(error).toBeNull();
    canalId = (data as { id: string }).id;
  });

  test.afterAll(async () => {
    await service.from("conversations").delete().eq("channel_session_id", canalId);
    for (const id of contatos) await service.from("contacts").delete().eq("id", id);
    await service.from("channel_sessions").delete().eq("id", canalId);
    if (funilId) await service.from("crm_pipelines").delete().eq("id", funilId);
    await service.from("crm_pipelines").delete().eq("organization_id", orgId).eq("slug", `entrada-e2e-outro-${SUFIXO}`);
    for (const id of Object.values(setores)) await service.from("departments").delete().eq("id", id);
  });

  test("o admin liga o número a um setor; conversa nova herda; a existente não muda; 'Sem departamento' desliga", async ({ page }) => {
    await loginComoAdmin(page, creds);
    await page.goto("/app/connections");
    const cartao = page.locator("div").filter({ hasText: CANAL }).filter({ has: page.getByTestId("departamento-do-canal") }).last();
    const seletor = cartao.getByTestId("departamento-do-canal").getByLabel("Departamento do número");
    await expect(seletor).toBeVisible({ timeout: 30_000 });
    await expect(seletor).toHaveValue("");
    expect((await novaConversa()).setor).toBeNull();

    await Promise.all([
      page.waitForResponse((r) => /\/api\/v1\/channel-sessions\/[^/]+$/.test(r.url()) && r.request().method() === "PATCH" && r.ok()),
      seletor.selectOption({ label: SETOR_1 }),
    ]);
    expect(await setorDoCanal()).toBe(setores[SETOR_1]);
    fs.mkdirSync(EVIDENCIA, { recursive: true });
    await page.screenshot({ path: path.join(EVIDENCIA, "01-numero-no-setor.png"), fullPage: true });

    const nova = await novaConversa();
    expect(nova.setor).toBe(setores[SETOR_1]);

    await Promise.all([
      page.waitForResponse((r) => /\/api\/v1\/channel-sessions\/[^/]+$/.test(r.url()) && r.request().method() === "PATCH" && r.ok()),
      seletor.selectOption({ label: SETOR_2 }),
    ]);
    const { data: existente } = await service.from("conversations").select("department_id").eq("id", nova.id).single();
    expect((existente as { department_id: string | null }).department_id).toBe(setores[SETOR_1]);
    expect((await novaConversa()).setor).toBe(setores[SETOR_2]);

    // D9: o funil de entrada do número (só os funis do departamento do número são oferecidos)
    const { data: f, error: eF } = await service
      .from("crm_pipelines")
      .insert({ organization_id: orgId, name: FUNIL, slug: `entrada-e2e-${SUFIXO}`, department_id: setores[SETOR_2], position: 99998 })
      .select("id")
      .single();
    expect(eF).toBeNull();
    funilId = (f as { id: string }).id;
    await page.reload();
    // Escopo no cartão: desde 2026-12-22 todo número mostra o seletor de funil (não só os que têm departamento).
    const entrada = cartao.getByTestId("funil-de-entrada-do-canal").locator("select");
    await expect(entrada.locator("option", { hasText: FUNIL })).toHaveCount(1, { timeout: 30_000 });
    await Promise.all([
      page.waitForResponse((r) => /\/api\/v1\/channel-sessions\/[^/]+$/.test(r.url()) && r.request().method() === "PATCH" && r.ok()),
      entrada.selectOption({ label: FUNIL }),
    ]);
    const { data: canal } = await service.from("channel_sessions").select("entry_pipeline_id").eq("id", canalId).single();
    expect((canal as { entry_pipeline_id: string | null }).entry_pipeline_id).toBe(funilId);
    await page.screenshot({ path: path.join(EVIDENCIA, "02-funil-de-entrada.png"), fullPage: true });

    // o funil de entrada não se arquiva enquanto o número o usa (409)
    const arquivar = await page.request.delete(`/api/v1/pipelines/${funilId}`);
    expect(arquivar.status()).toBe(409);
    expect((await arquivar.json()).error.code).toBe("pipeline_is_entry_of_channel");

    // Regra do piloto (2026-12-22): escolher um funil de OUTRO departamento leva o número para o departamento do funil.
    const FUNIL_OUTRO = `${FUNIL} (outro departamento)`;
    const { error: eF2 } = await service
      .from("crm_pipelines")
      .insert({ organization_id: orgId, name: FUNIL_OUTRO, slug: `entrada-e2e-outro-${SUFIXO}`, department_id: setores[SETOR_1], position: 99997 });
    expect(eF2).toBeNull();
    await page.reload();
    await expect(entrada.locator("option", { hasText: FUNIL_OUTRO })).toHaveCount(1, { timeout: 30_000 });
    await Promise.all([
      page.waitForResponse((r) => /\/api\/v1\/channel-sessions\/[^/]+$/.test(r.url()) && r.request().method() === "PATCH" && r.ok()),
      entrada.selectOption({ label: FUNIL_OUTRO }),
    ]);
    expect(await setorDoCanal()).toBe(setores[SETOR_1]);
    await expect(seletor).toHaveValue(setores[SETOR_1]!, { timeout: 15_000 });
    await page.screenshot({ path: path.join(EVIDENCIA, "02b-funil-leva-o-departamento.png"), fullPage: true });

    // tirar o departamento do número com entrada configurada é recusado (a entrada deixaria de ser do departamento)...
    // ...então primeiro volta ao padrão, e só depois "Sem departamento"
    await Promise.all([
      page.waitForResponse((r) => /\/api\/v1\/channel-sessions\/[^/]+$/.test(r.url()) && r.request().method() === "PATCH" && r.ok()),
      entrada.selectOption({ label: "Funil padrão da organização" }),
    ]);
    await Promise.all([
      page.waitForResponse((r) => /\/api\/v1\/channel-sessions\/[^/]+$/.test(r.url()) && r.request().method() === "PATCH" && r.ok()),
      seletor.selectOption({ label: "Sem departamento" }),
    ]);
    expect(await setorDoCanal()).toBeNull();
  });
});
