/**
 * E2E — o dono do funil escreve um EXEMPLO e uma AJUDA num campo do negócio, e quem
 * preenche o negócio vê os dois (spec `exigir-dados-no-ganho`, G1).
 *
 * Jornada, pela tela, como uma pessoa faria:
 *
 *  1. admin abre Configurações › Etapas do funil e, na seção de campos do funil,
 *     adiciona o campo «Parcelas» (texto longo) com exemplo e ajuda, e salva
 *  2. o banco guardou os dois textos em `pipelines.settings.fields`
 *  3. abre o negócio no quadro: o campo «Parcelas» mostra o exemplo DENTRO do campo
 *     vazio e a ajuda ABAIXO dele (posição medida por `getBoundingClientRect`), e a
 *     ajuda está ligada ao campo por `aria-describedby`
 *  4. um campo sem exemplo nem ajuda continua igual: nenhum parágrafo a mais
 *  5. depois de recarregar a página, os textos continuam lá
 *
 * ⚠️ NÃO cobre `required_on_won`: o controle «exigir ao ganhar» só entra no editor no G3,
 * junto com a cobrança no servidor (antes disso ele não faria nada). O teste dele nasce lá.
 *
 * O funil vem do gatilho `trg_seed_default_pipeline_for_org`, que semeia um em toda
 * organização nova: o estado de uma instalação fresca.
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { test, expect, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { uniqueEmail, loadEnvLocal } from "./helpers/auth";

const EVIDENCIA = path.join(process.cwd(), ".superpowers", "evidence");
const senha = "SenhaDoCampo!123";
const emailAdmin = uniqueEmail("campo-ajuda-admin");

const EXEMPLO = "15/01/2027 - 500,00 - PIX";
const AJUDA = "Uma por linha: data - valor - forma.";

let db: SupabaseClient;
let pipelineId = "";
let leadId = "";

test.beforeAll(async () => {
  fs.mkdirSync(EVIDENCIA, { recursive: true });
  const envLocal = loadEnvLocal();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? envLocal.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? envLocal.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error("SUPABASE_URL/SERVICE_ROLE_KEY ausentes (.env.local)");

  db = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

  const { data: criado, error: userError } = await db.auth.admin.createUser({
    email: emailAdmin,
    password: senha,
    email_confirm: true,
  });
  if (userError || !criado.user) throw new Error(`seed createUser: ${userError?.message}`);
  const adminId = criado.user.id;

  const { data: org, error: orgError } = await db
    .from("organizations")
    .insert({
      slug: `e2e-campo-ajuda-${Date.now()}`,
      display_name: "Loja E2E Campo com Ajuda",
      legal_name: "Loja E2E Campo com Ajuda",
      status: "active",
      created_by: adminId,
      // Já onboardada: o que se mede aqui é o campo, não o wizard.
      onboarded_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (orgError || !org) throw new Error(`seed org: ${orgError?.message}`);

  const { error: memberError } = await db.from("user_organizations").insert({
    user_id: adminId,
    organization_id: org.id,
    role: "admin",
    accepted_at: new Date().toISOString(),
  });
  if (memberError) throw new Error(`seed membership: ${memberError.message}`);

  const { data: funis } = await db
    .from("crm_pipelines")
    .select("id")
    .eq("organization_id", org.id)
    .eq("is_archived", false)
    .order("position");
  if (!funis?.[0]) throw new Error("a organização nasceu sem funil de fábrica");
  pipelineId = funis[0].id as string;

  const { data: etapa } = await db
    .from("crm_stages")
    .select("id")
    .eq("pipeline_id", pipelineId)
    .eq("is_archived", false)
    .order("position")
    .limit(1)
    .single();
  if (!etapa) throw new Error("o funil de fábrica não tem etapa");

  // Fixture: o negócio nasce direto no banco (criar negócio não é o que este spec prova).
  const { data: lead, error: leadError } = await db
    .from("crm_leads")
    .insert({
      organization_id: org.id,
      pipeline_id: pipelineId,
      stage_id: etapa.id,
      title: `Negócio campo com ajuda ${Date.now()}`,
      source: "manual",
    } as never)
    .select("id")
    .single();
  if (leadError || !lead) throw new Error(`seed lead: ${leadError?.message}`);
  leadId = (lead as { id: string }).id;
});

async function entrar(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Senha").fill(senha);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL(/\/(app|onboarding)\//, { timeout: 30_000 });
}

async function camposDoFunilNoBanco(): Promise<Array<Record<string, unknown>>> {
  const { data } = await db.from("crm_pipelines").select("settings").eq("id", pipelineId).single();
  const settings = (data?.settings ?? {}) as { fields?: Array<Record<string, unknown>> };
  return settings.fields ?? [];
}

test("o dono escreve exemplo e ajuda no campo; quem preenche o negócio vê os dois", async ({ browser }) => {
  test.setTimeout(180_000);
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await entrar(page, emailAdmin);

  // 1. O editor de campos do funil.
  await page.goto("/app/settings/tenant/pipelines");
  await expect(page.getByRole("heading", { name: "Etapas do funil" })).toBeVisible();
  await expect(page.getByText("Campos do lead neste funil")).toBeVisible();

  await page.getByRole("button", { name: "Adicionar campo" }).click();
  await page.getByLabel("Chave do campo 1").fill("faturamento_parcelas");
  await page.getByLabel("Rótulo do campo 1").fill("Parcelas");
  await page.getByLabel("Tipo do campo 1").click();
  await page.getByRole("option", { name: "textarea", exact: true }).click();
  await page.getByLabel("Exemplo exibido no campo 1").fill(EXEMPLO);
  await page.getByLabel("Ajuda abaixo do campo 1").fill(AJUDA);
  // Segundo campo, simples, sem exemplo nem ajuda: tem de continuar como sempre foi.
  await page.getByRole("button", { name: "Adicionar campo" }).click();
  await page.getByLabel("Chave do campo 2").fill("observacao_interna");
  await page.getByLabel("Rótulo do campo 2").fill("Observação interna");
  await page.screenshot({ path: path.join(EVIDENCIA, "campos-ajuda-01-editor.png"), fullPage: true });

  // Salvar é uma server action (POST na própria página, sem rota própria): o sinal de que
  // salvou é o aviso na tela e, de verdade, o que chegou ao banco.
  await page.getByRole("button", { name: "Salvar vocabulário e campos" }).click();
  await expect(page.getByText(/atualizado\./).first()).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(async () => (await camposDoFunilNoBanco()).some((c) => c.key === "faturamento_parcelas"), {
      timeout: 30_000,
    })
    .toBe(true);

  // 2. O banco guardou os dois textos, e só no campo que os recebeu.
  const campos = await camposDoFunilNoBanco();
  const parcelas = campos.find((c) => c.key === "faturamento_parcelas");
  const simples = campos.find((c) => c.key === "observacao_interna");
  expect(parcelas).toMatchObject({ type: "textarea", placeholder: EXEMPLO, help: AJUDA });
  expect(simples).toBeTruthy();
  expect(simples).not.toHaveProperty("placeholder");
  expect(simples).not.toHaveProperty("help");

  // 3. O negócio no quadro: exemplo dentro do campo, ajuda abaixo, ligada por aria-describedby.
  await page.goto(`/app/pipelines/${pipelineId}?lead=${leadId}`);
  const campo = page.getByLabel("Parcelas");
  await expect(campo).toBeVisible({ timeout: 30_000 });
  await expect(campo).toHaveAttribute("placeholder", EXEMPLO);
  await expect(campo).toHaveValue("");

  const ajuda = page.getByText(AJUDA, { exact: true });
  await expect(ajuda).toBeVisible();
  const ligacao = await campo.getAttribute("aria-describedby");
  expect(ligacao).toBeTruthy();
  await expect(page.locator(`#${ligacao}`)).toHaveText(AJUDA);

  // Medido por ferramenta, não a olho: a ajuda fica ABAIXO do campo, sem sobrepor, e não
  // estoura a largura da janela.
  const caixa = await page.evaluate(
    ([idCampo, idAjuda]) => {
      const c = document.getElementById(idCampo!)?.getBoundingClientRect();
      const a = document.getElementById(idAjuda!)?.getBoundingClientRect();
      return c && a
        ? { campoBottom: c.bottom, ajudaTop: a.top, ajudaRight: a.right, janela: window.innerWidth }
        : null;
    },
    ["cf-faturamento_parcelas", ligacao],
  );
  expect(caixa).not.toBeNull();
  expect(caixa!.ajudaTop).toBeGreaterThanOrEqual(caixa!.campoBottom - 1);
  expect(caixa!.ajudaRight).toBeLessThanOrEqual(caixa!.janela);
  // A gaveta do negócio rola por dentro: `fullPage` não a alcança e a captura saía cortada na dobra,
  // sem mostrar o campo. Rola o campo para a vista e captura a janela, como a pessoa veria.
  await ajuda.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(EVIDENCIA, "campos-ajuda-02-negocio.png") });

  // 4. O campo sem exemplo nem ajuda continua igual.
  const simplesEl = page.getByLabel("Observação interna");
  await expect(simplesEl).toBeVisible();
  expect(await simplesEl.getAttribute("aria-describedby")).toBeNull();
  expect(await simplesEl.getAttribute("placeholder")).toBeNull();

  // 5. Os textos sobrevivem a um recarregamento.
  await page.reload();
  await expect(page.getByLabel("Parcelas")).toHaveAttribute("placeholder", EXEMPLO, { timeout: 30_000 });
  await expect(page.getByText(AJUDA, { exact: true })).toBeVisible();

  await ctx.close();
});
