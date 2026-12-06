/**
 * DUAS EQUIPES E O TEMPO REAL (PRD-01 / #67, T8; CA-2, RF-9).
 *
 * Dois navegadores, um operador de cada setor, nenhum recarrega a página:
 *  1. uma conversa nova do SEU setor aparece sozinha;
 *  2. uma conversa nova do OUTRO setor nunca aparece (a RLS é avaliada por assinante no Realtime);
 *  3. a conversa transferida de Suporte para Comercial passa a existir só para quem a vê agora.
 *
 * Acompanhamento da T0(c): na sonda, um INSERT não chegou numa das três rodadas (perda não determinística,
 * causa não investigada, `02-design.md` §1). Esta spec repete com setores reais e, se a perda reaparecer,
 * o RF-9 NÃO está provado: investigar antes de declarar. Por isso o item 1 falha com o estado dos canais.
 *
 * ⚠️ FORA DO GATE (`FORA_DO_CI` em `e2e.yml`), pelo mesmo motivo de `inbox-tempo-real.spec.ts`: depende do
 * socket Realtime e do foco da janela, e um gate que reprova por moeda treina a reexecutar em vez de olhar.
 * Roda local: `pnpm exec playwright test tests/e2e/expediente-e-setor-tempo-real.spec.ts`. NÃO foi executada
 * no ambiente em que foi escrita (sem Supabase local de pé); a primeira execução é a medição.
 *
 * O item 3 mede só o que a RLS garante: depois da transferência quem perdeu o acesso não a lê mais. Se a lista
 * dele fica obsoleta até recarregar (design §1, comportamento (i)), isso é registrado, não asserido.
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

test.describe("duas equipes em tempo real", () => {
  test.describe.configure({ timeout: 240_000 });

  let eq: Equipes;

  test.beforeAll(async () => {
    eq = await montarEquipes("duas-equipes-rt");
  });

  test.afterAll(async () => {
    await desmontarEquipes(eq);
  });

  test("conversa nova chega só a quem vê o setor, sem recarregar", async ({ browser }) => {
    const ctxSuporte = await browser.newContext();
    const ctxComercial = await browser.newContext();
    const suporte = await ctxSuporte.newPage();
    const comercial = await ctxComercial.newPage();
    try {
      await entrar(suporte, eq, "suporte");
      await entrar(comercial, eq, "comercial");
      for (const p of [suporte, comercial]) {
        await p.goto("/app/inbox?filter=all");
        await expect(p.locator("[data-realtime-status]")).toHaveAttribute("data-realtime-status", "subscribed", {
          timeout: 20_000,
        });
      }
      await suporte.waitForTimeout(2_000); // o canal diz SUBSCRIBED antes de a RLS do assinante estar pronta

      const nomeSup = `RT Suporte ${eq.rodada}`;
      const nomeCom = `RT Comercial ${eq.rodada}`;
      await criarConversa(eq, nomeSup, eq.setor.suporte);
      await criarConversa(eq, nomeCom, eq.setor.comercial);

      // 1 e 2, nos dois navegadores, sem reload.
      await expect(suporte.getByText(nomeSup)).toBeVisible({ timeout: 25_000 });
      await expect(comercial.getByText(nomeCom)).toBeVisible({ timeout: 25_000 });
      await suporte.waitForTimeout(3_000); // quem não deveria receber teria recebido agora
      await expect(suporte.getByText(nomeCom)).toHaveCount(0);
      await expect(comercial.getByText(nomeSup)).toHaveCount(0);
      await suporte.screenshot({ path: path.join(EVIDENCIA, "rt-suporte.png"), fullPage: true });
      await comercial.screenshot({ path: path.join(EVIDENCIA, "rt-comercial.png"), fullPage: true });

      // 3: transferir de Suporte para Comercial. Depois de recarregar, cada um vê o que a RLS manda.
      const nomeMov = `RT Movida ${eq.rodada}`;
      const idMov = await criarConversa(eq, nomeMov, eq.setor.suporte);
      await expect(suporte.getByText(nomeMov)).toBeVisible({ timeout: 25_000 });
      const { error } = await eq.admin
        .from("conversations")
        .update({ department_id: eq.setor.comercial } as never)
        .eq("id", idMov);
      if (error) throw new Error(error.message);
      await suporte.reload();
      await comercial.reload();
      await expect(comercial.getByText(nomeMov)).toBeVisible({ timeout: 20_000 });
      await expect(suporte.getByText(nomeMov)).toHaveCount(0);
    } finally {
      await ctxSuporte.close();
      await ctxComercial.close();
    }
  });
});
