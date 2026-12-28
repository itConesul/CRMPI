/**
 * TAREFA E AGENDA SEGUEM O DEPARTAMENTO, PELA TELA (migration 0287; decisão do dono, 2026-12-26).
 *
 * Com o isolamento ligado, o atendente do Suporte não vê a tarefa nem o compromisso do Comercial, mas vê a tarefa que o
 * Comercial passou para ele. O gerente vê tudo. Organização própria (helpers/duas-equipes).
 */
import * as path from "node:path";

import { expect, test } from "@playwright/test";

import { desmontarEquipes, entrar, montarEquipes, type Equipes, type Pessoa } from "./helpers/duas-equipes";

const EVIDENCIA = path.join(process.cwd(), ".superpowers/evidence/tarefa-e-agenda-seguem-o-departamento");

test.describe("tarefa e agenda seguem o departamento (0287)", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });

  let eq: Equipes;
  const t = { suporte: "", comercial: "", passada: "" };
  const c = { suporte: "", comercial: "" };

  test.beforeAll(async () => {
    eq = await montarEquipes("tarefa-depto");
    const uid: Record<Pessoa, string> = { suporte: eq.usuarios[0]!, comercial: eq.usuarios[1]!, gerente: eq.usuarios[2]! };
    const inserir = async (tabela: string, linha: Record<string, unknown>) => {
      const { error } = await eq.admin.from(tabela).insert({ organization_id: eq.orgId, ...linha } as never);
      if (error) throw new Error(`${tabela}: ${error.message}`);
    };
    t.suporte = `Tarefa Suporte ${eq.rodada}`;
    t.comercial = `Tarefa Comercial ${eq.rodada}`;
    t.passada = `Tarefa Passada ${eq.rodada}`;
    await inserir("crm_tasks", { title: t.suporte, created_by: uid.suporte });
    await inserir("crm_tasks", { title: t.comercial, created_by: uid.comercial });
    await inserir("crm_tasks", { title: t.passada, created_by: uid.comercial, assigned_to: uid.suporte });

    // Hoje, ao meio-dia de São Paulo: dentro da semana e do horário que a grade mostra.
    const dia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    c.suporte = `Reuniao Suporte ${eq.rodada}`;
    c.comercial = `Reuniao Comercial ${eq.rodada}`;
    for (const quem of ["suporte", "comercial"] as const) {
      await inserir("calendar_appointments", {
        title: c[quem],
        starts_at: `${dia}T12:00:00-03:00`,
        ends_at: `${dia}T13:00:00-03:00`,
        status: "confirmed",
        owner_user_id: uid[quem],
      });
    }
  });

  test.afterAll(async () => {
    await desmontarEquipes(eq);
  });

  test("o atendente vê as tarefas do seu departamento e a que recebeu, nunca a do outro", async ({ page }) => {
    await entrar(page, eq, "suporte");
    await page.goto("/app/tasks");
    await expect(page.getByText(t.suporte).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(t.passada).first()).toBeVisible();
    await expect(page.getByText(t.comercial)).toHaveCount(0);
    await page.screenshot({ path: path.join(EVIDENCIA, "tarefas-suporte.png"), fullPage: true });
  });

  test("o atendente vê o compromisso do seu departamento, nunca o do outro", async ({ page }) => {
    await entrar(page, eq, "suporte");
    await page.goto("/app/agenda");
    await expect(page.getByText(c.suporte).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(c.comercial)).toHaveCount(0);
    await page.screenshot({ path: path.join(EVIDENCIA, "agenda-suporte.png"), fullPage: true });
  });

  test("o gerente vê as tarefas dos dois departamentos", async ({ page }) => {
    await entrar(page, eq, "gerente");
    await page.goto("/app/tasks");
    for (const n of [t.suporte, t.comercial, t.passada]) await expect(page.getByText(n).first()).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: path.join(EVIDENCIA, "tarefas-gerente.png"), fullPage: true });
  });
});
