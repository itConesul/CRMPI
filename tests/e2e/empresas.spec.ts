/**
 * EMPRESAS DOS CONTATOS (#171) — a jornada provada PELA TELA, como quem opera o CRM usaria.
 *
 *  1. cadastra uma empresa (nome, CNPJ, endereço, inscrições) e ela aparece na lista;
 *  2. o mesmo CNPJ de novo é recusado dizendo qual empresa o usa, e CNPJ inválido nem sai da tela;
 *  3. a página da empresa mostra o endereço e as inscrições; a lista e a busca acham a empresa;
 *  4. no contato: escolhe a empresa, preenche o endereço, e as duas páginas se enxergam;
 *  5. o agent edita mas não exclui; o manager exclui, e o contato fica, sem empresa;
 *  6. anonimizar um contato com empresa abre o aviso na Central, que leva à empresa.
 *
 * A API só prepara o que não está sob teste (o contato de partida); o que se prova é o que a tela faz.
 */
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

import { test, expect, type Page } from "@playwright/test";

import { lerCreds as lerCredsDoAdmin, loginComoAdmin } from "./helpers/login-admin";

const CREDS_PATH = path.join(process.cwd(), ".e2e-creds.json");

interface Creds {
  org_id: string;
  password: string;
  users: Record<string, { email: string }>;
}

function lerCreds(): Creds {
  const precisa = (c: Creds) => !c.users?.admin || !c.users?.manager || !c.users?.agent;
  if (!fs.existsSync(CREDS_PATH)) execFileSync("npx", ["tsx", "scripts/seed-e2e-credentials.ts"], { stdio: "inherit" });
  let c = JSON.parse(fs.readFileSync(CREDS_PATH, "utf8")) as Creds;
  if (precisa(c)) {
    execFileSync("npx", ["tsx", "scripts/seed-e2e-credentials.ts"], { stdio: "inherit" });
    c = JSON.parse(fs.readFileSync(CREDS_PATH, "utf8")) as Creds;
  }
  return c;
}

const creds = lerCreds();

/** Único por execução: o banco do e2e é compartilhado e o CNPJ é único por organização. */
const sufixo = `${process.pid}${Date.now()}`.slice(-8);
const EMPRESA = `Padaria Sol ${sufixo}`;
// 12 caracteres + 2 dígitos verificadores; este é o do exemplo da spec (`12ABC34501DE35`), no formato com máscara.
const CNPJ_MASCARA = "12.ABC.345/01DE-35";
const CNPJ_NORMALIZADO = "12ABC34501DE35";
const CONTATO = `Contato Empresa ${sufixo}`;
const CONTATO_2 = `Segundo Contato ${sufixo}`;
let empresaId = "";
let contatoId = "";

/** O admin tem MFA: ele entra pelo `loginComoAdmin`, não por aqui. */
async function entrarComo(page: Page, papel: "manager" | "agent"): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(creds.users[papel]!.email);
  await page.locator("#password").fill(creds.password);
  await page.getByRole("button", { name: /entrar/i }).click();
  await page.waitForURL(/\/app/, { timeout: 30_000 });
}

test.describe.configure({ mode: "serial" });

test("cadastra a empresa pela tela, e o CNPJ repetido ou inválido é recusado", async ({ page }) => {
  await entrarComo(page, "manager");
  // Se uma execução anterior deixou o CNPJ preso, libera antes (o banco do e2e é compartilhado).
  const antigas = await page.request.get(`/api/v1/companies?search=${encodeURIComponent(CNPJ_NORMALIZADO)}`);
  for (const c of ((await antigas.json()) as { data: Array<{ id: string }> }).data) {
    await page.request.delete(`/api/v1/companies/${c.id}`);
  }

  await page.goto("/app/companies");
  await expect(page.getByRole("heading", { name: "Empresas", level: 1 })).toBeVisible();
  // Lista vazia tem um segundo "Nova empresa", no estado vazio; `first()` é o do cabeçalho, que está sempre lá.
  await page.getByRole("button", { name: "Nova empresa" }).first().click();
  const dialogo = page.getByRole("dialog");

  await dialogo.getByLabel("Nome", { exact: true }).fill(EMPRESA);
  await dialogo.getByLabel("Razão social").fill(`Sol Panificadora ${sufixo} LTDA`);
  await dialogo.getByLabel("CNPJ").fill("12.345.678/0001-00"); // dígitos verificadores errados
  await dialogo.getByRole("button", { name: "Criar empresa" }).click();
  await expect(dialogo.getByRole("alert")).toContainText("CNPJ inválido");

  await dialogo.getByLabel("CNPJ").fill(CNPJ_MASCARA);
  // Os blocos vazios começam recolhidos (design §2.5): abrir é parte da jornada.
  await expect(dialogo.getByLabel("CEP")).toBeHidden();
  await dialogo.getByText("Endereço", { exact: true }).click();
  await dialogo.getByText("Inscrições", { exact: true }).click();
  await dialogo.getByLabel("CEP").fill("30130-000");
  await dialogo.getByLabel("Rua").fill("Rua da Bahia");
  await dialogo.getByLabel("Número").fill("S/N");
  await dialogo.getByLabel("Bairro").fill("Centro");
  await dialogo.getByLabel("Cidade").fill("Belo Horizonte");
  await dialogo.getByLabel("Estado").fill("MG");
  await dialogo.getByLabel("Inscrição estadual").fill("123.456.789-00");
  await dialogo.getByLabel("Inscrição municipal").fill("M-12/34");
  await dialogo.getByRole("button", { name: "Criar empresa" }).click();
  await expect(dialogo).toBeHidden();

  // Aparece na lista, com o CNPJ normalizado e o endereço numa linha; a busca acha pelo CNPJ com máscara.
  await page.getByPlaceholder(/Buscar por nome, razão social ou CNPJ/).fill(CNPJ_MASCARA);
  const linha = page.getByRole("row").filter({ hasText: EMPRESA });
  await expect(linha).toBeVisible();
  await expect(linha).toContainText(CNPJ_NORMALIZADO);
  await expect(linha).toContainText("Rua da Bahia");
  await linha.getByRole("link", { name: EMPRESA }).click();
  await page.waitForURL(/\/app\/companies\/[0-9a-f-]{36}$/);
  empresaId = page.url().split("/").pop()!;

  // O mesmo CNPJ numa segunda empresa: recusado, e a mensagem diz qual empresa o usa.
  await page.goto("/app/companies");
  await page.getByRole("button", { name: "Nova empresa" }).click();
  await dialogo.getByLabel("Nome", { exact: true }).fill(`Outra ${sufixo}`);
  await dialogo.getByLabel("CNPJ").fill(CNPJ_NORMALIZADO);
  await dialogo.getByRole("button", { name: "Criar empresa" }).click();
  await expect(page.getByText(new RegExp(`Este CNPJ já é usado pela empresa "${EMPRESA}"`))).toBeVisible();
});

test("a página da empresa mostra o endereço e as inscrições", async ({ page }) => {
  await entrarComo(page, "manager");
  await page.goto(`/app/companies/${empresaId}`);
  await expect(page.getByRole("heading", { name: EMPRESA, level: 1 })).toBeVisible();
  await expect(page.getByText("Rua da Bahia", { exact: true })).toBeVisible();
  await expect(page.getByText("Belo Horizonte", { exact: true })).toBeVisible();
  await expect(page.getByText("123.456.789-00", { exact: true })).toBeVisible();
  await expect(page.getByText("M-12/34", { exact: true })).toBeVisible();
  await expect(page.getByText("0 contatos")).toBeVisible();
});

test("no contato: escolhe a empresa e o endereço, e as duas páginas se enxergam", async ({ page }) => {
  await entrarComo(page, "manager");
  const criado = await page.request.post("/api/v1/contacts", { data: { display_name: CONTATO, source: "manual" } });
  expect(criado.status(), "não deu para criar o contato de partida").toBe(201);
  contatoId = ((await criado.json()) as { data: { contact: { id: string } } }).data.contact.id;

  await page.goto(`/app/contacts/${contatoId}`);
  await page.getByRole("button", { name: "Editar" }).click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByRole("button", { name: "Sem empresa" }).click();
  await page.getByPlaceholder("Buscar por nome ou CNPJ…").fill(sufixo);
  await page.getByRole("button", { name: new RegExp(EMPRESA) }).click();
  await dialogo.getByText("Endereço", { exact: true }).click();
  await dialogo.getByLabel("Rua").fill("Avenida do Contato");
  await dialogo.getByLabel("Cidade").fill("Contagem");
  await dialogo.getByRole("button", { name: "Salvar" }).click();
  await expect(dialogo).toBeHidden();

  // O contato mostra a empresa (link) e o endereço.
  await expect(page.getByRole("link", { name: EMPRESA })).toBeVisible();
  await expect(page.getByText("Avenida do Contato", { exact: true })).toBeVisible();
  await expect(page.getByText("Contagem", { exact: true })).toBeVisible();

  // CA-1: um segundo contato na mesma empresa, cada um com um negócio. A empresa mostra os dois contatos e os dois
  // negócios (o vínculo do segundo e os negócios vêm pela API: o que está sob teste é o que a PÁGINA mostra).
  const funilRes = await page.request.get("/api/v1/pipelines/default");
  expect(funilRes.status()).toBe(200);
  const funil = ((await funilRes.json()) as { data: { pipeline: { id: string }; stages: Array<{ id: string }> } }).data;
  const etapa = funil.stages[0]?.id;
  if (!etapa) throw new Error("funil padrão sem etapas — não há onde criar o negócio");
  const segundo = await page.request.post("/api/v1/contacts", {
    data: { display_name: CONTATO_2, source: "manual", company_id: empresaId },
  });
  expect(segundo.status()).toBe(201);
  const segundoId = ((await segundo.json()) as { data: { contact: { id: string } } }).data.contact.id;
  for (const [titulo, contato] of [
    [`Negócio A ${sufixo}`, contatoId],
    [`Negócio B ${sufixo}`, segundoId],
  ] as const) {
    const lead = await page.request.post("/api/v1/leads", {
      data: { pipeline_id: funil.pipeline.id, stage_id: etapa, title: titulo, contact_id: contato },
    });
    expect(lead.status()).toBe(201);
  }

  // A empresa lista os contatos e os negócios, e o contador sobe.
  await page.getByRole("link", { name: EMPRESA }).click();
  await expect(page.getByRole("heading", { name: EMPRESA, level: 1 })).toBeVisible();
  await expect(page.getByText("2 contatos", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: CONTATO, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: CONTATO_2, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: `Negócio A ${sufixo}` })).toBeVisible();
  await expect(page.getByRole("link", { name: `Negócio B ${sufixo}` })).toBeVisible();

  // Tirar a empresa pelo contato desfaz o vínculo (null limpa).
  await page.getByRole("link", { name: CONTATO, exact: true }).click();
  await page.getByRole("button", { name: "Editar" }).click();
  await dialogo.getByRole("button", { name: "Tirar a empresa" }).click();
  await dialogo.getByRole("button", { name: "Salvar" }).click();
  await expect(dialogo).toBeHidden();
  await page.goto(`/app/companies/${empresaId}`);
  await expect(page.getByText("1 contato", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: CONTATO_2, exact: true })).toBeVisible();
});

test("cadastra a empresa na hora, pelo diálogo de novo contato", async ({ page }) => {
  await entrarComo(page, "manager");
  const NA_HORA = `Empresa Na Hora ${sufixo}`;
  const NOVO = `Contato Na Hora ${sufixo}`;
  await page.goto("/app/contacts");
  await page.getByRole("button", { name: "Novo contato" }).click();
  const dialogo = page.getByRole("dialog").first();
  await dialogo.getByLabel("Nome", { exact: true }).fill(NOVO);
  await dialogo.getByLabel("Email").fill(`na-hora-${sufixo}@exemplo.com.br`);
  await dialogo.getByRole("button", { name: "Sem empresa" }).click();
  await page.getByPlaceholder("Buscar por nome ou CNPJ…").fill(NA_HORA);
  await page.getByRole("button", { name: "Cadastrar nova empresa" }).click();
  // O diálogo da empresa abre com o nome que foi digitado na busca.
  const dialogoEmpresa = page.getByRole("dialog").last();
  await expect(dialogoEmpresa.getByLabel("Nome", { exact: true })).toHaveValue(NA_HORA);
  await dialogoEmpresa.getByRole("button", { name: "Criar empresa" }).click();
  await expect(dialogo.getByRole("button", { name: NA_HORA })).toBeVisible();
  await dialogo.getByRole("button", { name: "Criar contato" }).click();
  await expect(dialogo).toBeHidden();

  await page.getByPlaceholder(/Buscar por nome, email ou telefone/).fill(NOVO);
  await page.getByRole("link", { name: NOVO }).click();
  await expect(page.getByRole("link", { name: NA_HORA })).toBeVisible();

  // Limpeza: a empresa criada aqui.
  const achadas = await page.request.get(`/api/v1/companies?search=${encodeURIComponent(NA_HORA)}`);
  for (const c of ((await achadas.json()) as { data: Array<{ id: string }> }).data) {
    expect((await page.request.delete(`/api/v1/companies/${c.id}`)).status()).toBe(204);
  }
});

test("anonimizar um contato com empresa abre o aviso na Central, que leva à empresa", async ({ page }) => {
  // Folga para a janela de TOTP, que o login de admin pode ter de esperar.
  test.setTimeout(150_000);
  await loginComoAdmin(page, lerCredsDoAdmin());
  // Volta a vincular (o teste anterior desfez) pela API: o que está sob teste é o aviso.
  const v = await page.request.patch(`/api/v1/contacts/${contatoId}`, { data: { company_id: empresaId } });
  expect(v.status()).toBe(200);

  await page.goto(`/app/contacts/${contatoId}`);
  await page.getByRole("tab", { name: "LGPD" }).click();
  await page.getByRole("button", { name: "Anonimizar contato" }).click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByLabel(/Justificativa/).fill("Pedido do titular, teste de ponta a ponta");
  await dialogo.getByRole("button", { name: "Continuar" }).click();
  await dialogo.getByLabel("Confirmação").fill("ANONIMIZAR");
  await dialogo.getByRole("button", { name: "Anonimizar permanentemente" }).click();
  await expect(page.getByText("Contato anonimizado.").first()).toBeVisible();

  // A empresa continua (Q1), sem o contato.
  await page.goto(`/app/companies/${empresaId}`);
  await expect(page.getByRole("heading", { name: EMPRESA, level: 1 })).toBeVisible();
  await expect(page.getByText("1 contato", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: CONTATO, exact: true })).toHaveCount(0);

  // O aviso está na Central, sem o nome da pessoa, e leva à empresa.
  await page.goto("/app/ai/inbox");
  const aviso = page.getByTestId("inbox-item").filter({ has: page.locator(`a[href="/app/companies/${empresaId}"]`) });
  await expect(aviso).toBeVisible();
  await expect(aviso).toContainText("Confira os dados de uma empresa");
  await expect(aviso).not.toContainText(CONTATO);
  await aviso.getByRole("link", { name: "Revisar empresa" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/companies/${empresaId}$`));
  await expect(page.getByRole("heading", { name: EMPRESA, level: 1 })).toBeVisible();
});

test("o agent edita mas não exclui; o manager exclui", async ({ page }) => {
  await entrarComo(page, "agent");
  await page.goto(`/app/companies/${empresaId}`);
  await expect(page.getByRole("button", { name: "Editar" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Excluir" })).toHaveCount(0);
  expect((await page.request.delete(`/api/v1/companies/${empresaId}`)).status()).toBe(403);

  await page.context().clearCookies();
  await entrarComo(page, "manager");
  await page.goto(`/app/companies/${empresaId}`);
  await page.getByRole("button", { name: "Excluir" }).click();
  await page.getByRole("button", { name: "Excluir empresa" }).click();
  await page.waitForURL(/\/app\/companies$/);
  await page.getByPlaceholder(/Buscar por nome, razão social ou CNPJ/).fill(sufixo);
  await expect(page.getByRole("row").filter({ hasText: EMPRESA })).toHaveCount(0);
});
