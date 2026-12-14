/**
 * Não existe cadastro público: o sistema é de UMA empresa e está na web. Pela tela: o login não oferece conta; `/signup`
 * leva ao login; o provedor recusa cadastro direto com a anon key (que vai para o navegador); e o único caminho de conta
 * nova é o convite — o admin convida, a pessoa abre o link, define a senha e entra na organização e no papel do convite.
 *
 * Sem envs: cria o próprio admin e a própria organização (service role). Com `E2E_OWNER_EMAIL`/`E2E_OWNER_PASSWORD`
 * (o dono criado pelo `bootstrap-owner`), convida a partir dele — é como se roda na instalação fresca.
 */
import { randomUUID } from "node:crypto";
import * as path from "node:path";

import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const SUPABASE = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const svc = createClient(SUPABASE, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

const SENHA = "SoPorConvite!2026#Deskcomm";
const EVIDENCIA = path.join(process.cwd(), ".superpowers", "evidence");
const donoDeFora = process.env.E2E_OWNER_EMAIL;
const admin = donoDeFora ?? `admin-${randomUUID().slice(0, 8)}@qa.local`;
const senhaDoAdmin = process.env.E2E_OWNER_PASSWORD ?? SENHA;
const convidado = `convidado-${randomUUID().slice(0, 8)}@qa.local`;

let orgId = "";
const usuarios: string[] = [];

test.beforeAll(async () => {
  if (donoDeFora) {
    // O wizard de onboarding é outra jornada: aqui ele é dado como concluído para o dono chegar à tela de convite.
    const { error } = await svc.from("organizations").update({ onboarded_at: new Date().toISOString() }).is("onboarded_at", null);
    if (error) throw error;
    return;
  }
  const { data, error } = await svc.auth.admin.createUser({ email: admin, password: SENHA, email_confirm: true });
  if (error || !data.user) throw error ?? new Error("sem admin");
  usuarios.push(data.user.id);
  const { data: org, error: e2 } = await svc
    .from("organizations")
    .insert({
      slug: `so-convite-${randomUUID().slice(0, 8)}`,
      display_name: "Empresa Só Por Convite",
      legal_name: "Empresa Só Por Convite",
      status: "active",
      created_by: data.user.id,
      onboarded_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (e2 || !org) throw e2 ?? new Error("sem org");
  orgId = org.id as string;
  const { error: e3 } = await svc
    .from("user_organizations")
    .insert({ organization_id: orgId, user_id: data.user.id, role: "admin", accepted_at: new Date().toISOString() });
  if (e3) throw e3;
});

test.afterAll(async () => {
  if (orgId) {
    await svc.from("user_organizations").delete().eq("organization_id", orgId);
    await svc.from("crm_stages").delete().eq("organization_id", orgId);
    await svc.from("crm_pipelines").delete().eq("organization_id", orgId);
    await svc.from("organizations").delete().eq("id", orgId);
  }
  for (const id of usuarios) await svc.auth.admin.deleteUser(id);
});

test("o login não oferece criar conta, e /signup leva ao login", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("button", { name: /entrar/i })).toBeVisible();
  await expect(page.getByText(/criar conta|não tem conta/i)).toHaveCount(0);
  await page.screenshot({ path: path.join(EVIDENCIA, "convite-1-login.png"), fullPage: true });

  await page.goto("/signup");
  await expect(page).toHaveURL(/\/login$/);
});

test("o provedor de auth recusa cadastro direto com a anon key", async () => {
  const email = `invasor-${randomUUID().slice(0, 8)}@qa.local`;
  const r = await fetch(`${SUPABASE}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: SENHA }),
  });
  const corpo = await r.text();
  expect(r.status, corpo).toBeGreaterThanOrEqual(400);
  expect(corpo).toMatch(/signup[s_ ]*(not allowed|disabled)|signup_disabled/i);
});

test("o admin convida; o convidado define a senha e entra na organização com o papel do convite", async ({ browser }) => {
  test.setTimeout(120_000);
  const doAdmin = await browser.newPage();
  await doAdmin.goto("/login");
  await doAdmin.locator("#email").fill(admin);
  await doAdmin.locator("#password").fill(senhaDoAdmin);
  await doAdmin.getByRole("button", { name: /entrar/i }).click();
  await doAdmin.waitForURL(/\/(app|onboarding)/, { timeout: 40_000 });

  await doAdmin.goto("/app/team/invite");
  await doAdmin.locator("#emails").fill(convidado);
  await doAdmin.getByRole("button", { name: /enviar convites/i }).click();
  // Sem RESEND_API_KEY (o estado de um primeiro deploy) a tela mostra o link para copiar.
  const link = doAdmin.locator("code", { hasText: "/team/accept-invite/" });
  await expect(link).toBeVisible({ timeout: 30_000 });
  const caminho = new URL((await link.innerText()).trim()).pathname;
  await doAdmin.screenshot({ path: path.join(EVIDENCIA, "convite-2-admin-convida.png"), fullPage: true });

  // Contexto novo: sem cookie nenhum, como quem abre o link do e-mail.
  const contexto = await browser.newContext();
  const pagina = await contexto.newPage();
  await pagina.goto(caminho);
  await expect(pagina.getByLabel("Email")).toHaveValue(convidado);
  await expect(pagina.getByLabel("Email")).toHaveAttribute("readonly", /.*/);
  await pagina.locator("#password").fill(SENHA);
  await pagina.locator("#password_confirm").fill(SENHA);
  await pagina.screenshot({ path: path.join(EVIDENCIA, "convite-3-define-senha.png"), fullPage: true });
  await pagina.getByRole("button", { name: /criar senha e entrar/i }).click();
  await expect(pagina).toHaveURL(/\/app(\/|$)/, { timeout: 40_000 });
  await pagina.screenshot({ path: path.join(EVIDENCIA, "convite-4-dentro.png"), fullPage: true });

  const { data } = await svc.auth.admin.listUsers({ perPage: 1000 });
  const novo = data.users.find((u) => u.email === convidado);
  expect(novo, "o usuário do convidado não foi criado").toBeTruthy();
  usuarios.push(novo!.id);
  const { data: vinculos } = await svc.from("user_organizations").select("organization_id, role").eq("user_id", novo!.id);
  const { data: doDono } = await svc
    .from("user_organizations")
    .select("organization_id, user_id")
    .eq("role", "admin")
    .is("revoked_at", null);
  expect(vinculos).toHaveLength(1);
  expect(vinculos![0]!.role).toBe("agent");
  expect(doDono!.map((v) => v.organization_id)).toContain(vinculos![0]!.organization_id);
  if (orgId) expect(vinculos![0]!.organization_id).toBe(orgId);

  // O mesmo link, de novo, não troca a senha de ninguém: quem já tem conta vai para o login.
  const outro = await (await browser.newContext()).newPage();
  await outro.goto(caminho);
  await expect(outro).toHaveURL(/\/login\?/, { timeout: 30_000 });
});
