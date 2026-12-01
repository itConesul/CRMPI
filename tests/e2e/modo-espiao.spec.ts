/**
 * #70 — a gerente acompanha a conversa de outro sem mexer no não lido do titular (CA-1, CA-3, CA-5,
 * CA-6, CA-9). Pela tela, com duas pessoas. Precondição: Supabase local e `.env.e2e`
 * (`tests/e2e/README.md`). Tudo nasce aqui e é apagado no fim.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";

import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser } from "@playwright/test";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";

const credentials = credenciaisSupabaseDeTeste();
const db = createClient(credentials.url, credentials.serviceRole, { auth: { persistSession: false } });
const password = `Local-${randomUUID()}!`;
const EVIDENCIA = ".superpowers/evidence/modo-espiao";

type Papel = "gerente" | "titular";
const users = {} as Record<Papel, { id: string; email: string }>;
let orgId = "";
let conversationId = "";

async function inserir(table: string, value: Record<string, unknown>): Promise<string> {
  const { data, error } = await db.from(table).insert(value).select("id").single();
  if (error) throw error;
  return data.id as string;
}

async function naoLidas(): Promise<number> {
  const { data, error } = await db
    .from("conversations")
    .select("unread_count_for_assignee")
    .eq("id", conversationId)
    .single();
  if (error) throw error;
  return data.unread_count_for_assignee as number;
}

async function visitasAuditadas(): Promise<number> {
  const { count, error } = await db
    .from("api_audit_log")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("action", "conversation.spy_viewed")
    .eq("resource_id", conversationId)
    .eq("actor_user_id", users.gerente.id);
  if (error) throw error;
  return count ?? 0;
}

test.beforeAll(async () => {
  orgId = await inserir("organizations", {
    slug: `espiao-${randomUUID()}`,
    legal_name: "Espião Ltda",
    display_name: "Espião",
    onboarded_at: new Date().toISOString(),
  });
  const pessoas: Array<[Papel, string, string]> = [
    ["gerente", "Gisele Gerente", "manager"],
    ["titular", "Tiago Titular", "agent"],
  ];
  for (const [chave, nome, role] of pessoas) {
    const email = `espiao-${chave}-${randomUUID()}@invariant.test`;
    const { data, error } = await db.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: nome },
    });
    if (error || !data.user) throw error;
    users[chave] = { id: data.user.id, email };
    await inserir("user_organizations", {
      organization_id: orgId,
      user_id: data.user.id,
      role,
      accepted_at: new Date().toISOString(),
    });
  }
  const canal = await inserir("channel_sessions", {
    organization_id: orgId,
    waha_session_name: `espiao-${randomUUID()}`,
    display_name: "Canal espião",
    status: "STOPPED",
    webhook_secret_encrypted: "\\x00",
  });
  const contato = await inserir("contacts", {
    organization_id: orgId,
    display_name: "Cliente do Espião",
    phone_number: "+5511999990070",
  });
  conversationId = await inserir("conversations", {
    organization_id: orgId,
    contact_id: contato,
    channel_session_id: canal,
    status: "claimed",
    assigned_to_user_id: users.titular.id,
    assigned_to_user_name: "Tiago Titular",
    assignee_kind: "user",
  });
  await inserir("messages", {
    organization_id: orgId,
    conversation_id: conversationId,
    channel_session_id: canal,
    contact_id: contato,
    direction: "inbound",
    type: "text",
    body: "Alguém pode me ajudar?",
    status: "received",
    sent_at: new Date().toISOString(),
  });
  // Depois da mensagem: o gatilho de entrada soma no contador, e o cenário pede exatamente 3.
  const { error } = await db.from("conversations").update({ unread_count_for_assignee: 3 }).eq("id", conversationId);
  if (error) throw error;
});

test.afterAll(async () => {
  if (orgId) {
    const r = await db.from("organizations").delete().eq("id", orgId);
    if (r.error) throw r.error;
  }
  for (const u of Object.values(users)) {
    const r = await db.auth.admin.deleteUser(u.id);
    if (r.error) throw r.error;
  }
});

async function entrar(browser: Browser, papel: Papel) {
  const ctx = await browser.newContext({ baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3001" });
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/login");
  await page.getByLabel(/e-?mail/i).fill(users[papel].email);
  await page.getByLabel(/senha/i).fill(password);
  await page.getByRole("button", { name: /entrar/i }).click();
  await page.waitForURL(/\/app(?:\/|$)/, { timeout: 60_000 });
  return { ctx, page };
}

test("a gerente vê o selo e não zera; o titular zera; quem assume passa a zerar", async ({ browser }) => {
  test.setTimeout(240_000);
  mkdirSync(EVIDENCIA, { recursive: true });
  const url = `/app/inbox?id=${conversationId}&filter=all`;

  // CA-3 e CA-5: a gerente abre, vê o selo e nenhum `mark-read` sai.
  const gerente = await entrar(browser, "gerente");
  const marcacoes: string[] = [];
  gerente.page.on("request", (r) => {
    if (r.url().includes("/mark-read")) marcacoes.push(r.url());
  });
  await gerente.page.goto(url);
  const selo = gerente.page.getByTestId("selo-conversa-de-outro");
  await expect(selo).toHaveText(/Conversa de Tiago Titular/);
  await expect(gerente.page.getByText("Alguém pode me ajudar?").first()).toBeVisible();
  await gerente.page.waitForTimeout(3_000); // o debounce do `mark-read` é de 1,5 s
  expect(marcacoes).toEqual([]);
  expect(await naoLidas()).toBe(3);
  await gerente.page.screenshot({ path: `${EVIDENCIA}/1-gerente-com-selo.png` });

  // CA-1: mesmo chamando a rota direto, o contador não muda.
  const direto = await gerente.page.request.post(`/api/v1/conversations/${conversationId}/mark-read`, {
    headers: { origin: new URL(gerente.page.url()).origin },
  });
  expect(direto.status()).toBe(200);
  expect(await naoLidas()).toBe(3);

  // CA-6: a leitura ficou registrada uma vez, e ler de novo na janela não soma.
  await expect.poll(visitasAuditadas, { timeout: 20_000 }).toBe(1);
  expect((await gerente.page.request.get(`/api/v1/conversations/${conversationId}/messages`)).status()).toBe(200);
  await gerente.page.waitForTimeout(2_000);
  expect(await visitasAuditadas()).toBe(1);

  // CA-2: o titular abre e o contador zera; sem selo.
  const titular = await entrar(browser, "titular");
  await titular.page.goto(url);
  await expect(titular.page.getByText("Alguém pode me ajudar?").first()).toBeVisible();
  await expect(titular.page.getByTestId("selo-conversa-de-outro")).toHaveCount(0);
  await expect.poll(naoLidas, { timeout: 20_000 }).toBe(0);
  await titular.ctx.close();

  // CA-9: a gerente vira titular. O selo some e o contador volta a zerar para ela.
  const passou = await db
    .from("conversations")
    .update({ assigned_to_user_id: users.gerente.id, assigned_to_user_name: "Gisele Gerente", unread_count_for_assignee: 2 })
    .eq("id", conversationId);
  if (passou.error) throw passou.error;
  await gerente.page.reload();
  await expect(gerente.page.getByText("Alguém pode me ajudar?").first()).toBeVisible();
  await expect(selo).toHaveCount(0);
  await expect.poll(naoLidas, { timeout: 20_000 }).toBe(0);
  await gerente.page.screenshot({ path: `${EVIDENCIA}/2-gerente-titular-sem-selo.png` });
  await gerente.ctx.close();
});
