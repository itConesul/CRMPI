/**
 * CA-13 (spec #71, PRD-05) — o aceite (3) da issue pela tela: conversa de canal oficial parada há 25 h não aceita texto
 * e só reabre por modelo. `docs/specs/sdd/71-respostas-rapidas-e-janela/`.
 *
 * Cria o próprio canal oficial e o apaga no fim: outras specs escolhem "o primeiro canal da organização".
 * Sem conta na Meta, a entrega não é provada — o que se mede é a recusa e o aceite do CRM.
 * Evidência em `.superpowers/evidence/janela-fechada/`.
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";

const CREDS_PATH = path.join(process.cwd(), ".e2e-creds.json");
const EVIDENCIA = path.join(process.cwd(), ".superpowers/evidence/janela-fechada");

interface Creds {
  password: string;
  org_id: string;
  users: Record<string, { id: string; email: string; role: string }>;
}

const marca = Date.now().toString(36);
const MODELO = `retorno_${marca}`;

let creds: Creds;
let admin: SupabaseClient;
let conversationId = "";
const criados: Array<[string, string]> = [];

async function inserir(tabela: string, linha: Record<string, unknown>): Promise<string> {
  const { data, error } = await admin.from(tabela).insert(linha as never).select("id").single();
  if (error || !data) throw new Error(`${tabela}: ${error?.message}`);
  const id = (data as { id: string }).id;
  criados.push([tabela, id]);
  return id;
}

test.describe("janela de 24 h fechada", () => {
  test.describe.configure({ timeout: 120_000 });

  test.beforeAll(async () => {
    creds = JSON.parse(fs.readFileSync(CREDS_PATH, "utf8")) as Creds;
    const c = credenciaisSupabaseDeTeste();
    admin = createClient(c.url, c.serviceRole, { auth: { persistSession: false } });

    const numero = await inserir("channel_sessions", {
      organization_id: creds.org_id,
      provider: "meta_cloud",
      meta_phone_number_id: `e2e-${marca}`,
      meta_waba_id: `e2e-${marca}`,
      webhook_secret_encrypted: "\\x00",
      status: "WORKING",
    });
    const contato = await inserir("contacts", {
      organization_id: creds.org_id,
      name: `Janela ${marca}`,
      display_name: `Janela ${marca}`,
      phone_number: `+55119${Date.now().toString().slice(-8)}`,
    });
    const ha25h = new Date(Date.now() - 25 * 3_600_000).toISOString();
    conversationId = await inserir("conversations", {
      organization_id: creds.org_id,
      contact_id: contato,
      channel_session_id: numero,
      status: "open",
      last_message_at: ha25h,
      last_inbound_at: ha25h,
      last_message_preview: "olá",
    });
    await inserir("meta_templates", {
      organization_id: creds.org_id,
      channel_session_id: numero,
      waba_id: `e2e-${marca}`,
      name: MODELO,
      language: "pt_BR",
      status: "APPROVED",
      contract_hash: "e2e",
      components: [{ type: "BODY", text: "Olá {{1}}, podemos continuar?" }],
    });
  });

  test.afterAll(async () => {
    if (conversationId) await admin.from("messages").delete().eq("conversation_id", conversationId);
    for (const [tabela, id] of criados.reverse()) await admin.from(tabela).delete().eq("id", id);
  });

  test("CA-13: não aceita texto, e reabre por modelo", async ({ page }) => {
    await page.goto("/login");
    await page.locator("#email").fill(creds.users.agent!.email);
    await page.locator("#password").fill(creds.password);
    await page.getByRole("button", { name: /entrar/i }).click();
    await page.waitForURL(/\/app/, { timeout: 60_000 });
    await page.goto(`/app/inbox/${conversationId}`);

    // Na tela: o campo de resposta está travado.
    const seletor = page.getByRole("combobox", { name: /modelo aprovado/i });
    await expect(seletor).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('textarea[aria-label="Mensagem"]')).toBeDisabled();

    // No servidor: quem contornar a tela leva 422, e nada fica gravado.
    const recusa = await page.request.post("/api/v1/messages", {
      data: { conversation_id: conversationId, type: "text", body: "oi" },
    });
    expect(recusa.status()).toBe(422);
    expect(((await recusa.json()) as { error: { code: string } }).error.code).toBe("outside_messaging_window");
    const mensagens = () =>
      admin.from("messages").select("type, body").eq("organization_id", creds.org_id).eq("conversation_id", conversationId);
    expect((await mensagens()).data).toEqual([]);

    // A saída: o modelo, preenchido ali.
    await seletor.selectOption(`${MODELO}|pt_BR`);
    await page.getByLabel(/Olá \{\{1\}\}/).fill("Ana");
    await expect(page.getByTestId("previa-do-modelo")).toHaveText("Olá Ana, podemos continuar?");
    fs.mkdirSync(EVIDENCIA, { recursive: true });
    await page.screenshot({ path: path.join(EVIDENCIA, "ca13-modelo.png") });

    const envio = page.waitForResponse((r) => r.url().endsWith("/api/v1/messages") && r.request().method() === "POST");
    await page.getByRole("button", { name: /enviar modelo/i }).click();
    expect((await envio).status()).toBe(201);
    await expect
      .poll(async () => (await mensagens()).data)
      .toEqual([{ type: "template", body: "Olá Ana, podemos continuar?" }]);
  });
});
