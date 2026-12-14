/**
 * A SEÇÃO "ETIQUETAS DAS CONVERSAS" — provada pelo browser, como o gerente a usaria (PRD-06 / #72, T4: RF-08, RF-09).
 *
 * O vocabulário de etiquetas tinha rota de leitura e nenhuma tela. Aqui o `admin` (que é `manager`+) abre
 * Configurações › Atendimento, inclui uma etiqueta, escolhe uma cor da paleta e salva; o dado chega ao banco PELA API
 * do produto, as demais chaves de `settings` seguem lá (RNF-02) e a lista continua sendo texto (RNF-01). O service
 * role só LÊ o que ficou gravado e restaura o estado original.
 *
 * A cor SÓ aparece nas conversas na T5; o CA-14 (a cor na lista) entra nesta spec quando ela chegar.
 *
 * Evidência (screenshots + medições) em `.superpowers/evidence/etiquetas-do-atendimento/`.
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";
import { CORES_DA_ETIQUETA } from "../../lib/conversas/cores-da-etiqueta";
import { abrirAtendimento } from "./helpers/atendimento";
import { lerCreds, loginComoAdmin, type CredsE2E } from "./helpers/login-admin";

const EVIDENCIA = path.join(process.cwd(), ".superpowers/evidence/etiquetas-do-atendimento");
const AZUL = CORES_DA_ETIQUETA.find((c) => c.id === "azul")!;

let creds: CredsE2E & { org_id: string };
let service: SupabaseClient;
let settingsOriginal: Record<string, unknown> = {};
const medicoes: Record<string, unknown> = {};

async function lerSettings(): Promise<Record<string, unknown>> {
  const { data, error } = await service.from("organizations").select("settings").eq("id", creds.org_id).single();
  if (error) throw new Error(`ler settings: ${error.message}`);
  return ((data as { settings: Record<string, unknown> | null }).settings ?? {}) as Record<string, unknown>;
}

async function gravarSettings(settings: Record<string, unknown>): Promise<void> {
  const { error } = await service.from("organizations").update({ settings } as never).eq("id", creds.org_id);
  if (error) throw new Error(`gravar settings: ${error.message}`);
}

async function captura(page: Page, nome: string): Promise<void> {
  fs.mkdirSync(EVIDENCIA, { recursive: true });
  await page.screenshot({ path: path.join(EVIDENCIA, `${nome}.png`), fullPage: true });
}

test.describe("seção de etiquetas das conversas", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });

  test.beforeAll(async () => {
    creds = lerCreds() as CredsE2E & { org_id: string };
    const raw = JSON.parse(fs.readFileSync(path.join(process.cwd(), ".e2e-creds.json"), "utf8")) as { org_id: string };
    creds.org_id = raw.org_id;
    const c = credenciaisSupabaseDeTeste();
    service = createClient(c.url, c.serviceRole, { auth: { persistSession: false } });
    settingsOriginal = await lerSettings();
  });

  test.afterAll(async () => {
    await gravarSettings(settingsOriginal);
    fs.mkdirSync(EVIDENCIA, { recursive: true });
    fs.writeFileSync(path.join(EVIDENCIA, "medicoes.json"), JSON.stringify(medicoes, null, 2));
  });

  test("o gerente inclui uma etiqueta, escolhe a cor e salva; as outras configurações ficam", async ({ page }) => {
    // Estado de instalação fresca: nenhuma etiqueta, e o resto das configurações preenchido (o merge da rota não
    // pode apagá-lo).
    const base: Record<string, unknown> = { ...settingsOriginal, routing: { mode: "round_robin" } };
    delete base.canonical_conversation_tags;
    delete base.conversation_tag_colors;
    await gravarSettings(base);

    await loginComoAdmin(page, creds);
    await abrirAtendimento(page);

    const secao = page.getByTestId("secao-etiquetas");
    await expect(secao).toBeVisible({ timeout: 30_000 });
    await expect(secao.getByRole("heading", { name: /etiquetas das conversas/i })).toBeVisible();
    await expect(page.getByTestId("etiquetas-vazio")).toBeVisible();
    await expect(page.getByTestId("etiquetas-salvar")).toBeDisabled();
    await captura(page, "01-antes");

    await page.getByTestId("etiqueta-nova").fill("Urgente");
    await page.getByTestId("etiqueta-incluir").click();
    await expect(page.getByTestId("etiqueta-urgente")).toBeVisible();
    await page.getByTestId(`etiqueta-cor-urgente-${AZUL.id}`).click();
    await expect(page.getByTestId(`etiqueta-cor-urgente-${AZUL.id}`)).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText("Há mudanças não salvas.")).toBeVisible();
    await captura(page, "02-incluida-e-pintada");

    const salvou = page.waitForResponse(
      (r) => r.url().includes("/api/v1/conversation-tags") && r.request().method() === "PUT",
    );
    await page.getByTestId("etiquetas-salvar").click();
    expect((await salvou).status(), "o PUT do produto aceita o que a tela montou").toBe(200);
    await expect(page.getByText("Etiquetas salvas.")).toBeVisible();

    // O dado chegou ao banco PELA API do produto: a lista segue sendo texto (RNF-01), a cor mora em chave própria
    // e as demais chaves de `settings` continuam lá (RNF-02).
    const gravado = await lerSettings();
    expect(gravado.canonical_conversation_tags).toEqual(["urgente"]);
    expect(gravado.conversation_tag_colors).toEqual({ urgente: AZUL.hex });
    expect(gravado.routing).toEqual({ mode: "round_robin" });
    medicoes.gravado = { tags: gravado.canonical_conversation_tags, colors: gravado.conversation_tag_colors };

    // O que a tela mostra depois de recarregar É o que está gravado, e a prévia leva a cor da paleta com texto legível.
    await page.reload();
    await expect(page.getByTestId("etiqueta-urgente")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId(`etiqueta-cor-urgente-${AZUL.id}`)).toHaveAttribute("aria-checked", "true");
    const previa = await page.getByTestId("etiqueta-previa-urgente").evaluate((el) => {
      const s = getComputedStyle(el);
      const canal = (c: string) => c.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number);
      const lum = ([r, g, b]: number[]) => {
        const f = (v: number) => {
          const x = v! / 255;
          return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
      };
      const a = lum(canal(s.backgroundColor));
      const b = lum(canal(s.color));
      return { fundo: s.backgroundColor, texto: s.color, contraste: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
    });
    medicoes.previa = previa;
    expect(previa.contraste, "texto legível sobre a cor escolhida").toBeGreaterThanOrEqual(4.5);
    await captura(page, "03-depois-de-recarregar");
  });

  test("retirar a etiqueta e salvar esvazia a lista e as cores, sem tocar no resto", async ({ page }) => {
    await gravarSettings({
      ...settingsOriginal,
      routing: { mode: "round_robin" },
      canonical_conversation_tags: ["urgente", "vip"],
      conversation_tag_colors: { urgente: AZUL.hex, vip: AZUL.hex },
    });
    await loginComoAdmin(page, creds);
    await abrirAtendimento(page);
    await expect(page.getByTestId("etiqueta-vip")).toBeVisible({ timeout: 30_000 });

    await page.getByTestId("etiqueta-retirar-vip").click();
    await expect(page.getByTestId("etiqueta-vip")).toHaveCount(0);
    const salvou = page.waitForResponse(
      (r) => r.url().includes("/api/v1/conversation-tags") && r.request().method() === "PUT",
    );
    await page.getByTestId("etiquetas-salvar").click();
    expect((await salvou).status()).toBe(200);

    const gravado = await lerSettings();
    expect(gravado.canonical_conversation_tags).toEqual(["urgente"]);
    expect(gravado.conversation_tag_colors).toEqual({ urgente: AZUL.hex }); // a cor da retirada foi embora
    expect(gravado.routing).toEqual({ mode: "round_robin" });
    await captura(page, "04-retirada");
  });

  test("no celular a seção cabe na largura da tela", async ({ browser }) => {
    await gravarSettings({
      ...settingsOriginal,
      canonical_conversation_tags: ["urgente", "vip", "garantia", "pos-venda"],
      conversation_tag_colors: { urgente: AZUL.hex },
    });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const page = await ctx.newPage();
      await loginComoAdmin(page, creds);
      await abrirAtendimento(page);
      await expect(page.getByTestId("secao-etiquetas")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("etiqueta-pos-venda")).toBeVisible();
      // Medido por ferramenta, nunca a olho.
      const m = await page.evaluate(() => {
        const secao = document.querySelector('[data-testid="secao-etiquetas"]')!;
        const r = secao.getBoundingClientRect();
        const botoes = Array.from(secao.querySelectorAll<HTMLElement>("button")).map((b) => Math.round(b.getBoundingClientRect().right));
        return {
          direitaDaSecao: Math.round(r.right),
          maiorDireitaDeBotao: Math.max(...botoes),
          pagina: document.documentElement.scrollWidth,
          janela: document.documentElement.clientWidth,
        };
      });
      medicoes.celular = m;
      expect(m.pagina).toBeLessThanOrEqual(m.janela);
      expect(m.maiorDireitaDeBotao).toBeLessThanOrEqual(m.janela);
      await captura(page, "05-celular");
    } finally {
      await ctx.close();
    }
  });
});
