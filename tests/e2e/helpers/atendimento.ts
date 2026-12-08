/**
 * Espera a tela Configurações › Atendimento responder a clique.
 *
 * O HTML chega pronto do servidor, então botão e texto ficam visíveis ANTES de o React
 * assumi-los, e o que o teste clica ou digita nesse intervalo se perde. No CI isso derrubava
 * um teste diferente desta tela a cada rodada.
 *
 * O sinal é a consulta de departamentos: a seção só a dispara depois de montada no browser.
 * Não serve para quem é redirecionado (atendente): a consulta nunca sai.
 */
import type { Page } from "@playwright/test";

export async function esperarAtendimento(page: Page, navegar: () => Promise<unknown>): Promise<void> {
  const montou = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/v1/departments" && r.request().method() === "GET",
  );
  await Promise.all([montou, navegar()]);
}

export async function abrirAtendimento(page: Page): Promise<void> {
  await esperarAtendimento(page, () => page.goto("/app/settings/atendimento"));
}

export async function recarregarAtendimento(page: Page): Promise<void> {
  await esperarAtendimento(page, () => page.reload());
}
