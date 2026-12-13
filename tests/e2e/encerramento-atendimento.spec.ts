import { createSupabaseSilenceSweepDb } from "../../lib/followup/silence-sweep";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { test, expect } from "@playwright/test";
import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";

const credentials = credenciaisSupabaseDeTeste();
const db = createClient(credentials.url, credentials.serviceRole, {
  auth: { persistSession: false },
});
const evidence = ".superpowers/evidence/comunidade-360";
test.use({ trace: "on" });
async function insert(table: string, values: Record<string, unknown>) {
  const { data, error } = await db.from(table).insert(values).select("id").single();
  if (error) throw error;
  return data.id as string;
}
test("fechar canal preserva demanda, desfecho explícito e nova entrada volta à fila", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const password = `Local-${randomUUID()}!`,
    email = `service-${randomUUID()}@invariant.test`;
  let org = "",
    user = "";
  const hits: string[] = [];
  const receiver = createServer((req, res) => {
    hits.push(req.url ?? "");
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: `test-${randomUUID()}` }));
  });
  const receiverUrl = new URL(process.env.WAHA_API_BASE_URL!);
  await new Promise<void>((resolve, reject) => {
    receiver.once("error", reject);
    receiver.listen(Number(receiverUrl.port), receiverUrl.hostname, resolve);
  });
  mkdirSync(evidence, { recursive: true });
  try {
    const created = await db.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error || !created.data.user) throw created.error;
    user = created.data.user.id;
    org = await insert("organizations", {
      display_name: "Atendimento local",
      legal_name: "Atendimento local",
      slug: `service-${randomUUID()}`,
      onboarded_at: new Date().toISOString(),
    });
    const membership = await db
      .from("user_organizations")
      .insert({
        organization_id: org,
        user_id: user,
        role: "admin",
        accepted_at: new Date().toISOString(),
      });
    if (membership.error) throw membership.error;
    const contact = await insert("contacts", {
      organization_id: org,
      display_name: "Cliente Encerramento",
      phone_number: "+5511999887666",
    });
    const channels = await Promise.all(
      [1, 2].map((i) =>
        insert("channel_sessions", {
          organization_id: org,
          waha_session_name: `service-${i}-${randomUUID()}`,
          display_name: `Canal ${i}`,
          status: "WORKING",
          webhook_secret_encrypted: "\\x00",
        }),
      ),
    );
    const conversations = await Promise.all(
      channels.map((session) =>
        insert("conversations", {
          organization_id: org,
          contact_id: contact,
          channel_session_id: session,
          status: "open",
        }),
      ),
    );
    const conversation = conversations[0]!;
    async function inbound(body: string) {
      const sentAt = new Date().toISOString();
      await insert("messages", {
        organization_id: org,
        contact_id: contact,
        conversation_id: conversation,
        channel_session_id: channels[0],
        direction: "inbound",
        type: "text",
        status: "received",
        sent_via: "ai",
        body,
        sent_at: sentAt,
      });
      const marked = await db.rpc("fn_mark_conversation_message", {
        p_conv: conversation,
        p_direction: "inbound",
        p_preview: body,
        p_at: sentAt,
      });
      if (marked.error) throw marked.error;
    }
    await inbound("Primeiro atendimento");
    const originalBoundary = await db.rpc("fn_service_boundary", { p_org: org, p_conversation: conversation });
    if (originalBoundary.error) throw originalBoundary.error;
    const initial = await db
      .from("conversations")
      .select("current_demanda_id")
      .eq("id", conversation)
      .single();
    if (initial.error) throw initial.error;
    const demand = initial.data.current_demanda_id;
    const link = await db
      .from("demanda_conversas")
      .insert({
        organization_id: org,
        conversation_id: conversations[1],
        demanda_id: demand,
        service_revision: 1,
      });
    if (link.error) throw link.error;
    await insert("lead_notes", {
      organization_id: org,
      contact_id: contact,
      headline: "Preferência de horário",
      body: "Prefere conversar pela manhã.",
    });
    await page.goto("/login");
    await page.getByLabel(/e-?mail/i).fill(email);
    await page.getByLabel(/senha/i).fill(password);
    await page.getByRole("button", { name: /entrar/i }).click();
    await page.waitForURL(/\/app(?:\/|$)/);
    await page.goto(`/app/inbox/${conversation}`);
    const panel = page.getByTestId("inbox-demandas");
    await expect(panel.getByText("Demanda vigente neste canal")).toBeVisible();
    await expect(page.getByTestId("inbox-memoria")).toContainText("Preferência de horário");
    page.on("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Finalizar atendimento", exact: true }).click();
    await expect
      .poll(
        async () =>
          (await db.from("conversations").select("status").eq("id", conversation).single()).data
            ?.status,
      )
      .toBe("closed");
    expect(
      (await db.from("demandas").select("fechada_em").eq("id", demand).single()).data?.fechada_em,
    ).toBeNull();
    expect(
      (await db.from("conversations").select("status").eq("id", conversations[1]).single()).data
        ?.status,
    ).toBe("open");
    await expect(
      panel.getByRole("button", { name: "Encerrar demanda", exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: `${evidence}/task4-conversa-fechada-demanda-aberta.png`,
      fullPage: true,
    });
    await panel.getByRole("button", { name: "Encerrar demanda", exact: true }).click();
    await panel.getByLabel("Desfecho da demanda").selectOption("resolvida");
    await panel.getByRole("button", { name: "Confirmar desfecho", exact: true }).click();
    await expect(panel).toContainText("Nenhuma demanda aberta.");
    await expect(page.getByTestId("inbox-memoria")).toContainText("Histórico encerrado");
    await inbound("Voltei para novo atendimento");
    await expect(panel.getByText("Demanda vigente neste canal")).toBeVisible();
    await page.goto("/app/inbox?filter=unassigned");
    await page.getByText("Voltei para novo atendimento", { exact: true }).first().click();
    await expect(
      page.getByTestId("inbox-demandas").getByText("Demanda vigente neste canal"),
    ).toBeVisible();
    const current = await db
      .from("conversations")
      .select("current_demanda_id,status")
      .eq("id", conversation)
      .single();
    expect(current.data?.current_demanda_id).not.toBe(demand);
    expect(current.data?.status).toBe("open");
    await page.getByRole("button", { name: "Assumir", exact: true }).click();
    await expect(page.getByRole("button", { name: "Liberar", exact: true })).toBeVisible();
    await expect(page.getByText("Sem responsável", { exact: true })).toHaveCount(0);
    await page
      .getByRole("textbox", { name: "Mensagem", exact: true })
      .fill("Olá, vamos cuidar deste novo atendimento.");
    await page.getByRole("button", { name: "Enviar", exact: true }).click();
    await expect.poll(() => hits.filter((url) => url.includes("sendText")).length).toBe(1);
    await expect(
      page.getByText("Olá, vamos cuidar deste novo atendimento.", { exact: true }).first(),
    ).toBeVisible();
    const box = await page.getByTestId("inbox-demandas").boundingBox();
    expect(box?.width).toBeGreaterThan(150);
    await page.screenshot({ path: `${evidence}/task4-reaberto-respondido.png`, fullPage: true });
    await page.getByRole("button", { name: "Finalizar atendimento", exact: true }).click();
    await expect
      .poll(
        async () =>
          (await db.from("conversations").select("status").eq("id", conversation).single()).data
            ?.status,
      )
      .toBe("closed");
    await insert("agent_cases", { organization_id: org, conversation_id: conversation,
      title: "Caso de atendimento anterior", summary: "Resposta pendente anterior", blocker: "Decisão humana",
      context_snapshot: { service_boundary: originalBoundary.data } });
    await page.goto("/app/ai/cases");
    await page.getByTestId("case-item").filter({ hasText: "Caso de atendimento anterior" }).click();
    await page.getByRole("radio", { name: /Não consigo — passar pra humano/ }).click();
    await page.getByPlaceholder("Escreva sua resposta para a IA...").fill("Resposta registrada após mudança do atendimento");
    await page.getByRole("button", { name: "Enviar", exact: true }).click();
    await expect(page.getByText("Resposta registrada; não repassada porque o atendimento mudou. Revise a conversa.", { exact: true })).toBeVisible();
    expect(hits.filter((url) => url.includes("sendText"))).toHaveLength(1);
    await page.goto("/app/ai/inbox");
    await expect(page.getByRole("heading", { name: "Central de avisos" })).toBeVisible();
    await expect(page.getByTestId("inbox-item")).toContainText("Resposta registrada; atendimento mudou");
    await page.screenshot({ path: `${evidence}/task4-caso-obsoleto-aviso.png`, fullPage: true });
    await page.goto(`/app/inbox/${conversation}`);
    await expect(page.getByTestId("inbox-memoria")).toContainText("Histórico encerrado");
    const language = await db.auth.admin.updateUserById(user, { user_metadata: { locale: "es" } });
    if (language.error) throw language.error;
    await page.reload();
    await expect(page.getByTestId("inbox-memoria")).toContainText("Historial cerrado — sin tareas pendientes");
    await expect(page.getByTestId("inbox-memoria")).toContainText("Resuelta");
    await page.screenshot({ path: `${evidence}/task4-historico-es.png`, fullPage: true });
    await page.getByRole("button", { name: "Reabrir", exact: true }).click();
    await expect.poll(async () => (await db.from("conversations").select("status").eq("organization_id",org).eq("id",conversation).single()).data?.status).toBe("open");
    await page.getByRole("button", { name: "Finalizar atención", exact: true }).click();
    await expect.poll(async () => (await db.from("conversations").select("status").eq("organization_id",org).eq("id",conversation).single()).data?.status).toBe("closed");
    expect(hits.filter((url) => url.includes("sendText"))).toHaveLength(1);

  } finally {
    await context.close().catch(() => undefined);
    await new Promise<void>((resolve) => receiver.close(() => resolve()));
    if (org) await db.from("organizations").delete().eq("id", org);
    if (user) await db.auth.admin.deleteUser(user);
  }
});


test("silêncio consulta proveniência real pelo PostgREST: legado e reabertura não viram nova autorização", async () => {
  const org = await insert("organizations", { slug: `silence-${randomUUID()}`, display_name: "Silêncio local", legal_name: "Silêncio local" });
  try {
    const contact = await insert("contacts", { organization_id: org, name: "Silêncio", phone_number: "+5511988776554" });
    const session = await insert("channel_sessions", { organization_id: org, waha_session_name: randomUUID(), status: "WORKING", webhook_secret_encrypted: "\\x00" });
    const conversation = await insert("conversations", { organization_id: org, contact_id: contact, channel_session_id: session, status: "open" });
    const rpc = async (name: string, args: Record<string, unknown>) => { const result = await db.rpc(name, args); if (result.error) throw result.error; return result.data; };
    const inbound = async (at: string) => {
      const id = await insert("messages", { organization_id: org, contact_id: contact, conversation_id: conversation, channel_session_id: session, type: "text", direction: "inbound", status: "received", sent_via: "ai", sent_at: at, body: "Mensagem" });
      await rpc("fn_mark_conversation_message", { p_conv: conversation, p_direction: "inbound", p_preview: "Mensagem", p_at: at });
      return id;
    };
    const old = await inbound(new Date(Date.now() - 600_000).toISOString());
    const sweep = createSupabaseSilenceSweepDb(db);
    const cutoff = new Date(Date.now() + 1000).toISOString();
    expect(await sweep.loadSilentContactIds(org, cutoff, [])).toEqual([contact]);
    const legacy = await db.from("messages").update({ service_revision: null, demanda_id: null, demanda_revision: null }).eq("organization_id", org).eq("id", old);
    if (legacy.error) throw legacy.error;
    expect(await sweep.loadSilentContactIds(org, cutoff, [])).toEqual([]);
    await rpc("fn_service_status", { p_org: org, p_conversation: conversation, p_status: "closed" });
    await rpc("fn_service_begin", { p_org: org, p_contact: contact, p_session: session });
    expect(await sweep.loadSilentContactIds(org, cutoff, [])).toEqual([]);
    await inbound(new Date().toISOString());
    expect(await sweep.loadSilentContactIds(org, new Date(Date.now() + 1000).toISOString(), [])).toEqual([contact]);
    await rpc("fn_service_status", { p_org: org, p_conversation: conversation, p_status: "closed" });
    await rpc("fn_service_begin", { p_org: org, p_contact: contact, p_session: session });
    expect(await sweep.loadSilentContactIds(org, new Date(Date.now() + 1000).toISOString(), [])).toEqual([]);
  } finally { await db.from("organizations").delete().eq("id", org); }
});

// PRD-06 (#72), T2: o ciclo do atendimento pela tela e as sete abas na coluna estreita.
test("CA-06, CA-15 e CA-16: finalizar muda de aba na hora, arquivar guarda, e as sete abas ficam à vista e são alcançáveis", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const password = `Local-${randomUUID()}!`,
    email = `ciclo-${randomUUID()}@invariant.test`;
  let org = "",
    user = "";
  mkdirSync(evidence, { recursive: true });
  try {
    const created = await db.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error || !created.data.user) throw created.error;
    user = created.data.user.id;
    org = await insert("organizations", {
      display_name: "Ciclo local",
      legal_name: "Ciclo local",
      slug: `ciclo-${randomUUID()}`,
      onboarded_at: new Date().toISOString(),
    });
    const membership = await db.from("user_organizations").insert({
      organization_id: org,
      user_id: user,
      role: "manager", // vê as sete abas, que é o pior caso de largura
      accepted_at: new Date().toISOString(),
    });
    if (membership.error) throw membership.error;
    const contact = await insert("contacts", {
      organization_id: org,
      display_name: "Cliente do Ciclo",
      phone_number: "+5511999000111",
    });
    const session = await insert("channel_sessions", {
      organization_id: org,
      waha_session_name: `ciclo-${randomUUID()}`,
      display_name: "Canal do ciclo",
      status: "WORKING",
      webhook_secret_encrypted: "\\x00",
    });
    const conversation = await insert("conversations", {
      organization_id: org,
      contact_id: contact,
      channel_session_id: session,
      status: "open",
    });
    const status = async () =>
      (await db.from("conversations").select("status").eq("id", conversation).single()).data?.status;

    await page.goto("/login");
    await page.getByLabel(/e-?mail/i).fill(email);
    await page.getByLabel(/senha/i).fill(password);
    await page.getByRole("button", { name: /entrar/i }).click();
    await page.waitForURL(/\/app(?:\/|$)/);
    page.on("dialog", (dialog) => dialog.accept());

    await page.goto(`/app/inbox/${conversation}`);
    await page.getByRole("button", { name: "Assumir", exact: true }).click();
    await expect(page.getByRole("button", { name: "Liberar", exact: true })).toBeVisible();

    const aba = (nome: string) => page.getByRole("tab", { name: new RegExp(`^${nome}`) });
    // O CA parte de uma conversa JÁ assumida: a tela é recarregada, porque "Assumir" não é uma das ações do RF-06.
    await page.goto("/app/inbox?filter=attending");
    await expect(aba("Em atendimento")).toHaveText(/Em atendimento\s*1/);
    await page.getByText("Cliente do Ciclo").first().click();
    await page.getByRole("button", { name: "Finalizar atendimento", exact: true }).click();
    // 5 s é o critério: o contador sozinho só se atualizaria a cada 30 s.
    await expect(aba("Em atendimento")).not.toHaveText(/1/, { timeout: 5_000 });
    await expect.poll(status).toBe("closed");
    await page.screenshot({ path: `${evidence}/72-finalizada-em-atendimento-vazia.png` });
    await aba("Finalizadas").click();
    await expect(page.getByText("Cliente do Ciclo").first()).toBeVisible();

    await page.getByText("Cliente do Ciclo").first().click();
    await page.getByRole("button", { name: "Arquivar", exact: true }).click();
    await expect.poll(status).toBe("archived");
    await aba("Arquivadas").click();
    await expect(page.getByText("Cliente do Ciclo").first()).toBeVisible();
    await page.screenshot({ path: `${evidence}/72-arquivada.png` });

    const nomes = ["Fila", "Minhas", "Em atendimento", "Todas", "Finalizadas", "Arquivadas", "Automático"];
    for (const [width, height] of [[1280, 720], [390, 844]] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/app/inbox");
      await expect(aba("Fila")).toBeVisible();
      // MEDIÇÃO antes de qualquer clique: o clique rola a barra sozinho e esconderia o problema.
      const medida = await page.evaluate(() => {
        const abas = [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
        const barra = abas[0]!.closest<HTMLElement>('[role="tablist"]')!;
        const caixa = barra.getBoundingClientRect();
        return {
          larguraDaBarra: Math.round(caixa.width),
          larguraDoConteudo: barra.scrollWidth,
          larguraVisivel: barra.clientWidth,
          // CA-16: linhas = tops distintos das abas (arredondados, para ignorar subpixel).
          linhas: new Set(abas.map((a) => Math.round(a.getBoundingClientRect().top))).size,
          abas: abas.map((a) => {
            const r = a.getBoundingClientRect();
            return { nome: a.textContent, inteira: r.left >= caixa.left - 1 && r.right <= caixa.right + 1 };
          }),
          pagina: document.documentElement.scrollWidth,
        };
      });
      console.info(`[72] ${width}x${height} ${JSON.stringify(medida)}`);
      await page.screenshot({ path: `${evidence}/72-abas-${width}x${height}.png` });
      expect(medida.pagina).toBeLessThanOrEqual(width);
      // CA-16 (T2b): as sete aparecem INTEIRAS dentro da barra, em no máximo duas linhas, sem rolar na horizontal.
      expect(medida.abas.filter((a) => !a.inteira).map((a) => a.nome), `${width}×${height}: abas cortadas`).toEqual([]);
      expect(medida.linhas, `${width}×${height}: linhas de abas`).toBeLessThanOrEqual(2);
      expect(medida.larguraDoConteudo).toBeLessThanOrEqual(medida.larguraVisivel);
      for (const nome of nomes.slice(0, medida.abas.length)) {
        await aba(nome).click();
        await expect(aba(nome)).toHaveAttribute("aria-selected", "true");
      }
      expect(medida.abas).toHaveLength(7);
    }
  } finally {
    await context.close().catch(() => undefined);
    if (org) await db.from("organizations").delete().eq("id", org);
    if (user) await db.auth.admin.deleteUser(user);
  }
});
