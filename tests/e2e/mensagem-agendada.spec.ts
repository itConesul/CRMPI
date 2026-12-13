/**
 * CA-34 (spec #71, PRD-05, spec B) — o aceite (2) da issue pela tela: o atendente agenda uma resposta, fecha o
 * navegador, o disparador roda como o `scheduler` o roda, e a mensagem aparece na conversa. `docs/specs/sdd/71-agendamento-de-mensagens/`.
 *
 * O envio é provado com um receiver HTTP real na porta do `WAHA_API_BASE_URL` (o rig aponta para 127.0.0.1:3999,
 * onde ninguém escuta): o que se mede é o `POST /api/sendText` que chegou, com o texto e o destinatário, e não um
 * dublê dentro do processo. Sem conta de WhatsApp, a ENTREGA ao celular não é provada — só o que o CRM mandou.
 *
 * Esperar de verdade o horário agendado deixaria a spec lenta e frágil; por isso, depois de provar na tela que a
 * agendada nasceu `pending`, o horário dela é recuado no banco para "agora". É o único atalho: tudo o mais — a
 * tela, a rota, o cron, o `sendMessageHandler` com ator `user` e cliente admin — é o caminho de produção.
 *
 * Cria o próprio canal e a própria conversa, e os apaga no fim. Evidência em `.superpowers/evidence/mensagem-agendada/`.
 */
import * as fs from "node:fs";
import { createServer, type Server } from "node:http";
import * as path from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, request, test, type Page } from "@playwright/test";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";

const CREDS_PATH = path.join(process.cwd(), ".e2e-creds.json");
const EVIDENCIA = path.join(process.cwd(), ".superpowers/evidence/mensagem-agendada");

interface Creds {
  password: string;
  org_id: string;
  users: Record<string, { id: string; email: string; role: string }>;
}

const marca = Date.now().toString(36);
const TEXTO = `Retorno combinado ${marca}: segue o orçamento.`;
const TELEFONE = `55119${Date.now().toString().slice(-8)}`;

let creds: Creds;
let admin: SupabaseClient;
let conversationId = "";
let canalId = "";
let receiver: Server | undefined;
const recebidos: Array<{ url: string; corpo: Record<string, unknown> }> = [];
const criados: Array<[string, string]> = [];

async function inserir(tabela: string, linha: Record<string, unknown>): Promise<string> {
  const { data, error } = await admin.from(tabela).insert(linha as never).select("id").single();
  if (error || !data) throw new Error(`${tabela}: ${error?.message}`);
  const id = (data as { id: string }).id;
  criados.push([tabela, id]);
  return id;
}

async function entrar(page: Page): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(creds.users.agent!.email);
  await page.locator("#password").fill(creds.password);
  await page.getByRole("button", { name: /entrar/i }).click();
  await page.waitForURL(/\/app/, { timeout: 60_000 });
}

/** "YYYY-MM-DDTHH:mm" no relógio local, que é o que o `datetime-local` aceita. */
function campoLocal(instante: Date): string {
  const d = new Date(instante.getTime() - instante.getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

test.describe("mensagem agendada", () => {
  test.describe.configure({ timeout: 180_000 });

  test.beforeAll(async () => {
    creds = JSON.parse(fs.readFileSync(CREDS_PATH, "utf8")) as Creds;
    const c = credenciaisSupabaseDeTeste();
    admin = createClient(c.url, c.serviceRole, { auth: { persistSession: false } });

    const base = new URL(process.env.WAHA_API_BASE_URL ?? "");
    expect(["127.0.0.1", "localhost", "::1", "[::1]"]).toContain(base.hostname);
    receiver = createServer((req, res) => {
      let corpo = "";
      req.on("data", (p) => (corpo += String(p)));
      req.on("end", () => {
        let json: Record<string, unknown> = {};
        try {
          json = JSON.parse(corpo || "{}") as Record<string, unknown>;
        } catch {
          // corpo que não é JSON fica vazio: a asserção abaixo acusa
        }
        recebidos.push({ url: `${req.method ?? ""} ${req.url ?? ""}`, corpo: json });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: `true_${TELEFONE}@c.us_E2E${marca.toUpperCase()}` }));
      });
    });
    await new Promise<void>((resolve, reject) => {
      receiver!.once("error", reject);
      receiver!.listen(Number(base.port), base.hostname, resolve);
    });

    canalId = await inserir("channel_sessions", {
      organization_id: creds.org_id,
      waha_session_name: `agendada-${marca}`,
      display_name: `Canal agendada ${marca}`,
      status: "WORKING",
      webhook_secret_encrypted: "\\x00",
    });
    // Janela aberta o dia todo: a spec não pode depender da hora em que o CI a roda.
    const knobs = await admin.from("channel_knobs").insert({
      organization_id: creds.org_id,
      channel_session_id: canalId,
      window_start_hour: 0,
      window_end_hour: 24,
      allow_sunday: true,
      timezone: "UTC",
      throttle_ms: 0,
      jitter_max_ms: 0,
    });
    if (knobs.error) throw new Error(`channel_knobs: ${knobs.error.message}`); // some com o canal (on delete cascade)
    const contato = await inserir("contacts", {
      organization_id: creds.org_id,
      name: `Agendada ${marca}`,
      display_name: `Agendada ${marca}`,
      phone_number: `+${TELEFONE}`,
      force_human: true,
    });
    conversationId = await inserir("conversations", {
      organization_id: creds.org_id,
      contact_id: contato,
      channel_session_id: canalId,
      status: "open",
      assigned_to_user_id: creds.users.agent!.id,
      bot_silenced_until: "infinity",
      last_message_at: new Date().toISOString(),
      last_message_preview: "olá",
    });
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve) => (receiver ? receiver.close(() => resolve()) : resolve()));
    if (conversationId) {
      await admin.from("scheduled_messages").delete().eq("conversation_id", conversationId);
      await admin.from("agent_inbox_items").delete().eq("conversation_id", conversationId);
      await admin.from("messages").delete().eq("conversation_id", conversationId);
    }
    for (const [tabela, id] of criados.reverse()) {
      await admin.from(tabela).delete().eq("id", id);
    }
  });

  test("CA-34: agenda pela tela, fecha o navegador, o disparador envia e a mensagem aparece", async ({ browser }) => {
    fs.mkdirSync(EVIDENCIA, { recursive: true });

    // 1. Pela tela: escreve, agenda para daqui a 3 minutos e vê a pendente com data, hora e fuso.
    const contexto = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await contexto.newPage();
    await entrar(page);
    await page.goto(`/app/inbox/${conversationId}`);
    const campo = page.locator('textarea[aria-label="Mensagem"]');
    await expect(campo).toBeVisible({ timeout: 30_000 });
    await campo.fill(TEXTO);
    await page.getByRole("button", { name: "Agendar envio" }).click();
    await expect(page.getByTestId("agendar-fuso")).toContainText(/Fuso:\s*\S+/);
    await page.getByLabel("Data e hora").fill(campoLocal(new Date(Date.now() + 3 * 60_000)));
    await page.screenshot({ path: path.join(EVIDENCIA, "1-dialogo.png") });
    const criacao = page.waitForResponse(
      (r) => r.url().includes(`/conversations/${conversationId}/scheduled-messages`) && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Agendar", exact: true }).click();
    expect((await criacao).status()).toBe(201);

    const banner = page.getByTestId("mensagens-agendadas");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("1 mensagem agendada");
    await expect(banner).toContainText(TEXTO);
    await expect(campo).toHaveValue(""); // o composer limpou o campo
    await page.screenshot({ path: path.join(EVIDENCIA, "2-pendente-na-conversa.png") });

    // Celular (390×844): o aviso cabe na largura, sem rolagem lateral, e a data com fuso não come o texto.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(banner).toBeVisible();
    const medida = await banner.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { direita: r.right, rolagem: el.scrollWidth - el.clientWidth, pagina: document.documentElement.scrollWidth };
    });
    expect(medida.direita).toBeLessThanOrEqual(390);
    expect(medida.rolagem).toBeLessThanOrEqual(1);
    expect(medida.pagina).toBeLessThanOrEqual(390);
    await page.screenshot({ path: path.join(EVIDENCIA, "2b-pendente-celular.png") });
    await page.setViewportSize({ width: 1280, height: 720 });

    const pendente = await admin
      .from("scheduled_messages")
      .select("id, status, author_user_id, body")
      .eq("organization_id", creds.org_id)
      .eq("conversation_id", conversationId);
    expect(pendente.data).toHaveLength(1);
    expect(pendente.data![0]).toMatchObject({
      status: "pending",
      author_user_id: creds.users.agent!.id,
      body: TEXTO,
    });
    const agendadaId = pendente.data![0]!.id as string;

    // 2. Fecha o navegador. Quem envia agora é o servidor.
    await contexto.close();
    expect(recebidos).toHaveLength(0); // nada saiu antes da hora

    // 3. O horário chega (atalho declarado no cabeçalho) e o cron roda como o `scheduler` o roda.
    const vence = await admin
      .from("scheduled_messages")
      .update({ scheduled_for: new Date(Date.now() - 1_000).toISOString() })
      .eq("organization_id", creds.org_id)
      .eq("id", agendadaId);
    expect(vence.error).toBeNull();

    const segredo = process.env.INTERNAL_CRON_SECRET || process.env.INTERNAL_SECRET;
    if (!segredo) throw new Error("QA precisa da credencial local do cron.");
    const cron = await request.newContext({
      baseURL: `http://localhost:${process.env.E2E_PORT ?? "3001"}`,
    });
    const rodada = await cron.post("/api/v1/cron/scheduled-messages", {
      headers: { authorization: `Bearer ${segredo}` },
    });
    expect(rodada.status()).toBe(200);
    await cron.dispose();

    // 4. A agendada virou `sent` ligada à mensagem; o canal recebeu o texto certo para o número certo.
    await expect
      .poll(
        async () =>
          (await admin.from("scheduled_messages").select("status, message_id").eq("id", agendadaId).single()).data,
        { timeout: 30_000 },
      )
      .toMatchObject({ status: "sent", message_id: agendadaId });

    const envio = recebidos.filter((r) => r.url.includes("/api/sendText"));
    expect(envio).toHaveLength(1);
    // O produto assina o texto com o nome de quem atende (`*Nome:*` e quebra de linha): o texto agendado vai inteiro depois dela.
    expect(envio[0]!.corpo).toMatchObject({ session: `agendada-${marca}`, text: expect.stringContaining(TEXTO) });
    expect(String(envio[0]!.corpo.text)).toMatch(/^\*[^*]+:\*\n/);
    expect(String(envio[0]!.corpo.chatId)).toContain(TELEFONE);

    const mensagem = await admin
      .from("messages")
      .select("body, direction, status, sent_by_user_id")
      .eq("organization_id", creds.org_id)
      .eq("conversation_id", conversationId);
    expect(mensagem.data).toHaveLength(1);
    expect(mensagem.data![0]).toMatchObject({
      body: expect.stringContaining(TEXTO),
      direction: "outbound",
      status: "sent",
      sent_by_user_id: creds.users.agent!.id,
    });

    // 5. Quem volta à conversa a vê, e a lista de agendadas já não mostra nada.
    const volta = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page2 = await volta.newPage();
    await entrar(page2);
    await page2.goto(`/app/inbox/${conversationId}`);
    await expect(page2.getByText(TEXTO).first()).toBeVisible({ timeout: 30_000 });
    await expect(page2.getByTestId("mensagens-agendadas")).toHaveCount(0);
    await page2.screenshot({ path: path.join(EVIDENCIA, "3-mensagem-na-conversa.png") });
    await volta.close();
  });
});
