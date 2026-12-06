/**
 * DUAS EQUIPES, PELA TELA (PRD-01 / #67, T8; CA-2).
 *
 * "Operador de Suporte não vê conversa de Comercial." Provado como a pessoa faria: entrando no navegador com
 * a conta de cada operador, abrindo o inbox, tentando o link direto e a API que a tela usa. O banco é só
 * semeado e limpo pelo service role; a RLS que decide é a do produto.
 *
 * O que NÃO prova: o Realtime (spec irmã `expediente-e-setor-tempo-real.spec.ts`, fora do gate pelo mesmo
 * motivo de `inbox-tempo-real`) e a tela do interruptor (`departamentos-tela.spec.ts`). O CA-1 (expediente) já
 * é provado por `expediente-barra-a-acao.spec.ts` e `expediente-na-tela.spec.ts`.
 *
 * Organização própria, com `visibility_mode = all`: o SETOR é a única coisa que esconde uma conversa de um
 * `agent`. Com o modo `own` não saberíamos se foi o dono ou o setor.
 */
import * as path from "node:path";

import { expect, test } from "@playwright/test";

import {
  criarConversa,
  desmontarEquipes,
  entrar,
  montarEquipes,
  type Equipes,
} from "./helpers/duas-equipes";

const EVIDENCIA = path.join(process.cwd(), ".superpowers/evidence/expediente-e-setor");

test.describe("duas equipes: cada operador vê só o seu setor (CA-2)", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });

  let eq: Equipes;
  let nomeSuporte = "";
  let nomeComercial = "";
  let nomeSemSetor = "";
  let idComercial = "";

  test.beforeAll(async () => {
    eq = await montarEquipes("duas-equipes");
    nomeSuporte = `Cliente Suporte ${eq.rodada}`;
    nomeComercial = `Cliente Comercial ${eq.rodada}`;
    nomeSemSetor = `Cliente Sem Setor ${eq.rodada}`;
    await criarConversa(eq, nomeSuporte, eq.setor.suporte);
    idComercial = await criarConversa(eq, nomeComercial, eq.setor.comercial);
    await criarConversa(eq, nomeSemSetor, null);
  });

  test.afterAll(async () => {
    await desmontarEquipes(eq);
  });

  test("operador de Suporte vê Suporte e a conversa sem setor, nunca a de Comercial", async ({ page }) => {
    await entrar(page, eq, "suporte");
    await page.goto("/app/inbox?filter=all");
    await expect(page.getByText(nomeSuporte)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(nomeSemSetor)).toBeVisible();
    await expect(page.getByText(nomeComercial)).toHaveCount(0);
    await page.screenshot({ path: path.join(EVIDENCIA, "suporte.png"), fullPage: true });
  });

  test("operador de Comercial vê o inverso", async ({ page }) => {
    await entrar(page, eq, "comercial");
    await page.goto("/app/inbox?filter=all");
    await expect(page.getByText(nomeComercial)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(nomeSemSetor)).toBeVisible();
    await expect(page.getByText(nomeSuporte)).toHaveCount(0);
    await page.screenshot({ path: path.join(EVIDENCIA, "comercial.png"), fullPage: true });
  });

  test("o gerente vê as três: o isolamento não o alcança", async ({ page }) => {
    await entrar(page, eq, "gerente");
    await page.goto("/app/inbox?filter=all");
    await expect(page.getByText(nomeSuporte)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(nomeComercial)).toBeVisible();
    await expect(page.getByText(nomeSemSetor)).toBeVisible();
    await page.screenshot({ path: path.join(EVIDENCIA, "gerente.png"), fullPage: true });
  });

  test("o link direto e a API para a conversa do outro setor não entregam nada", async ({ page }) => {
    await entrar(page, eq, "suporte");
    const r = await page.request.get(`/api/v1/conversations/${idComercial}`);
    expect(r.ok()).toBe(false);
    expect(await r.text()).not.toContain(nomeComercial);

    await page.goto(`/app/inbox/${idComercial}`);
    await expect(page.getByText(/fora do seu acesso/i)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(nomeComercial)).toHaveCount(0);
    await page.screenshot({ path: path.join(EVIDENCIA, "link-direto.png"), fullPage: true });
  });
});
