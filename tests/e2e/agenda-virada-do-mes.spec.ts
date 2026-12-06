import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import {
  escolherDiaDesenhado,
  escolherPrimeiroDiaCheio,
  escolherUltimoDiaCheio,
} from "./helpers/agenda-semana-integra";

/**
 * #173, item 4 — os helpers da agenda quando o mês corrente NÃO TEM MAIS VAGA.
 *
 * Em 30/11 o `e2e` reprovou dois PRs que não tocavam na agenda: os helpers
 * exigiam um dia clicável no mês em tela ANTES de ter o plano de avançar o mês.
 * Como o `e2e` é check obrigatório, o fim do mês bloqueava qualquer merge, e no
 * dia seguinte a mesma branch passava sem commit novo.
 *
 * Aqui o fim do mês não é esperado, é FIXADO: o relógio do navegador vai para o
 * último dia do mês corrente às 23h30. O painel pede os horários a partir desse
 * instante, então o mês em tela chega sem vaga em qualquer dia em que a suíte
 * rode. Só lê: nenhum caso confirma marcação.
 */
const RAIZ = path.resolve(__dirname, "../..");

interface Creds {
  password: string;
  users: Record<string, { email: string } | undefined>;
  agenda?: { tipo_nome: string };
}

function lerCreds(): Creds {
  const p = path.join(RAIZ, ".e2e-creds.json");
  if (!fs.existsSync(p)) throw new Error("`.e2e-creds.json` ausente — rode `scripts/seed-e2e-credentials.ts`");
  let c = JSON.parse(fs.readFileSync(p, "utf8")) as Creds;
  if (!c.agenda) {
    execFileSync("npx", ["tsx", "scripts/seed-e2e-agenda.ts"], { stdio: "inherit", cwd: RAIZ });
    c = JSON.parse(fs.readFileSync(p, "utf8")) as Creds;
  }
  if (!c.agenda) throw new Error("seed-e2e-agenda não gravou o bloco `agenda`");
  return c;
}

/** Abre o painel no tipo do seed, com o navegador no fim do mês. */
async function abrirPainelNoFimDoMes(page: Page): Promise<{ ultimoDiaDoMes: string }> {
  const creds = lerCreds();
  await page.goto("/login");
  await page.getByLabel(/e-?mail/i).fill(creds.users.manager!.email);
  await page.getByLabel(/senha/i).fill(creds.password);
  await page.getByRole("button", { name: /entrar/i }).click();
  await page.waitForURL(/\/app(\/|$)/, { timeout: 20_000 });
  await page.goto("/app/agenda");
  await expect(page.getByTestId("tela-agenda")).toBeVisible({ timeout: 25_000 });

  // Calculado no browser: é o fuso que a tela usa para nomear os dias.
  const fim = await page.evaluate(() => {
    const hoje = new Date();
    const d = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0, 23, 30);
    const dd = (n: number) => String(n).padStart(2, "0");
    return { instante: d.getTime(), dia: `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}` };
  });
  await page.clock.setFixedTime(fim.instante);

  await page.getByRole("button", { name: /Novo agendamento/i }).click();
  await expect(page.getByTestId("tipos-de-agendamento")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: new RegExp(`^${creds.agenda!.tipo_nome}`) }).click();
  return { ultimoDiaDoMes: fim.dia };
}

/** Os sete dias da semana seguinte ao relógio fixado, como a grade os nomearia. */
const semanaSeguinte = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const agora = new Date();
    const dd = (n: number) => String(n).padStart(2, "0");
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - agora.getDay() + 7 + i, 12);
      return `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}`;
    });
  });

async function conferirEscolha(page: Page, dia: string, ultimoDiaDoMes: string) {
  expect(dia > ultimoDiaDoMes, `o dia ${dia} devia ser do mês seguinte a ${ultimoDiaDoMes}`).toBe(true);
  await expect(page.getByTestId("painel-de-marcacao")).toHaveAttribute("data-tempo", "escolhendo-horario");
}

test.describe("agenda na virada do mês: os helpers avançam o mês", () => {
  test("escolherPrimeiroDiaCheio", async ({ page }) => {
    const { ultimoDiaDoMes } = await abrirPainelNoFimDoMes(page);
    await conferirEscolha(page, await escolherPrimeiroDiaCheio(page), ultimoDiaDoMes);
  });

  test("escolherUltimoDiaCheio", async ({ page }) => {
    const { ultimoDiaDoMes } = await abrirPainelNoFimDoMes(page);
    await conferirEscolha(page, await escolherUltimoDiaCheio(page), ultimoDiaDoMes);
  });

  test("escolherDiaDesenhado", async ({ page }) => {
    const { ultimoDiaDoMes } = await abrirPainelNoFimDoMes(page);
    const dias = await semanaSeguinte(page);
    const dia = await escolherDiaDesenhado(page, dias);
    expect(dias).toContain(dia);
    // A semana seguinte ao último dia do mês pode começar ainda nele (esses dias
    // já passaram e não são clicáveis), então o escolhido é do mês seguinte.
    await conferirEscolha(page, dia, ultimoDiaDoMes);
  });
});
