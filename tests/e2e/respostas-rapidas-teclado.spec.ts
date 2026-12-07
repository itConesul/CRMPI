/**
 * CA-06 (spec #71, PRD-05) — o aceite (1) da issue pela tela: `/boas` filtra e, com Enter, preenche o
 * nome real do cliente e o de quem atende. `docs/specs/sdd/71-respostas-rapidas-e-janela/`.
 *
 * Evidência em `.superpowers/evidence/respostas-rapidas/`.
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";

const CREDS_PATH = path.join(process.cwd(), ".e2e-creds.json");
const EVIDENCIA = path.join(process.cwd(), ".superpowers/evidence/respostas-rapidas");

interface Creds {
  password: string;
  org_id: string;
  users: Record<string, { id: string; email: string; role: string }>;
}

const marca = Date.now().toString(36);
const CLIENTE = `Ana Souza ${marca}`;
const ATALHO = `boas${marca}`;

let creds: Creds;
let admin: SupabaseClient;
let conversationId = "";
let respostaId = "";

async function inserir(tabela: string, linha: Record<string, unknown>): Promise<string> {
  const { data, error } = await admin.from(tabela).insert(linha as never).select("id").single();
  if (error || !data) throw new Error(`${tabela}: ${error?.message}`);
  return (data as { id: string }).id;
}

test.describe("respostas rápidas pelo teclado", () => {
  test.describe.configure({ timeout: 120_000 });

  test.beforeAll(async () => {
    creds = JSON.parse(fs.readFileSync(CREDS_PATH, "utf8")) as Creds;
    const c = credenciaisSupabaseDeTeste();
    admin = createClient(c.url, c.serviceRole, { auth: { persistSession: false } });

    const { data: sessao } = await admin
      .from("channel_sessions")
      .select("id")
      .eq("organization_id", creds.org_id)
      .limit(1)
      .maybeSingle();
    if (!sessao) throw new Error("nenhum channel_session na organização");

    const contactId = await inserir("contacts", {
      organization_id: creds.org_id,
      name: CLIENTE,
      display_name: CLIENTE,
    });
    conversationId = await inserir("conversations", {
      organization_id: creds.org_id,
      contact_id: contactId,
      channel_session_id: (sessao as { id: string }).id,
      status: "open",
      last_message_at: new Date().toISOString(),
      last_inbound_at: new Date().toISOString(),
      last_message_preview: "olá",
    });
    respostaId = await inserir("message_templates", {
      organization_id: creds.org_id,
      owner_user_id: creds.users.agent!.id,
      title: `Boas-vindas ${marca}`,
      shortcut: ATALHO,
      body: "Olá {{nome_cliente}}, aqui é {{nome_atendente}}.",
    });
  });

  test.afterAll(async () => {
    if (respostaId) await admin.from("message_templates").delete().eq("id", respostaId);
  });

  test("CA-06: /boas filtra e Enter preenche os nomes reais, sem enviar", async ({ page }) => {
    await page.goto("/login");
    await page.locator("#email").fill(creds.users.agent!.email);
    await page.locator("#password").fill(creds.password);
    await page.getByRole("button", { name: /entrar/i }).click();
    await page.waitForURL(/\/app/, { timeout: 60_000 });

    await page.goto(`/app/inbox/${conversationId}`);
    const campo = page.locator('textarea[aria-label="Mensagem"]');
    await expect(campo).toBeEnabled({ timeout: 30_000 });

    await campo.pressSequentially(`/${ATALHO}`);
    const opcao = page.getByRole("option", { name: new RegExp(`Boas-vindas ${marca}`) });
    await expect(opcao).toHaveAttribute("aria-selected", "true");
    fs.mkdirSync(EVIDENCIA, { recursive: true });
    await page.screenshot({ path: path.join(EVIDENCIA, "ca06-menu.png") });

    await campo.press("Enter");
    await expect(campo).toHaveValue(`Olá ${CLIENTE}, aqui é E2E Agent.`);
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await page.screenshot({ path: path.join(EVIDENCIA, "ca06-preenchida.png") });

    // O Enter escolheu a resposta; não mandou nada ao cliente.
    const { count } = await admin
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", creds.org_id)
      .eq("conversation_id", conversationId);
    expect(count).toBe(0);
  });
});
