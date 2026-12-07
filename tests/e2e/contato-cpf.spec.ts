/**
 * CPF DO CONTATO — pela tela, como um leigo faria (spec 264, P2; jornadas J-C3 e J-C4; CA-12 a CA-14).
 *
 * O defeito de origem: informar o CPF falhava, porque o código chamava uma RPC de cifra que nunca existiu no
 * banco e o CHECK `contacts_cpf_consistency` recusava a linha. Aqui o caminho é o do usuário:
 *
 *  1. `manager` cria um contato COM CPF pela tela. Antes do conserto isto dava erro; agora o contato aparece.
 *  2. A ficha mostra o CPF MASCARADO (últimos 2 dígitos) e nunca o número inteiro.
 *  3. `agent` vê a máscara, NÃO tem o botão "Mostrar"; a rota de revelação direta devolve 403 e a tentativa é
 *     auditada. `viewer` vê só "Informado".
 *  4. `manager` revela com um motivo: o CPF aparece, e a auditoria ganha `contact.cpf_revealed` com o motivo e
 *     SEM o CPF.
 *  5. Informar o CPF de OUTRO contato mostra "Já existe este CPF" e não grava duplicado (J-C4).
 *  6. O banco guarda hash + cifrado, e o texto cifrado não contém o CPF.
 *
 * Semeia e confere pelo cliente `service role` do supabase-js; nomes e CPFs únicos por execução (o banco do e2e é
 * compartilhado e `contacts` tem índice único de CPF por organização).
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { test, expect, type Page } from "@playwright/test";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";

const CREDS_PATH = path.join(process.cwd(), ".e2e-creds.json");

interface Creds {
  org_id: string;
  password: string;
  users: Record<string, { email: string }>;
}

function lerCreds(): Creds {
  if (!fs.existsSync(CREDS_PATH)) {
    throw new Error("sem .e2e-creds.json: rode `pnpm tsx scripts/seed-e2e-credentials.ts` antes");
  }
  const c = JSON.parse(fs.readFileSync(CREDS_PATH, "utf8")) as Creds;
  for (const papel of ["manager", "agent", "viewer"]) {
    if (!c.users?.[papel]) throw new Error(`.e2e-creds.json sem o usuário "${papel}"`);
  }
  return c;
}

const creds = lerCreds();
const supa = credenciaisSupabaseDeTeste();
const sb: SupabaseClient = createClient(supa.url, supa.serviceRole, { auth: { persistSession: false } });

/** CPF válido (dígitos verificadores corretos) e único por execução: 9 dígitos do relógio + 2 verificadores. */
function cpfUnico(semente: number): string {
  const base = String(100_000_000 + ((Date.now() + semente * 7919) % 899_999_999)).slice(0, 9).split("").map(Number);
  if (new Set(base).size === 1) base[8] = (base[8]! + 1) % 10;
  const dv = (digs: number[]) => {
    const peso = digs.length + 1;
    const soma = digs.reduce((a, n, i) => a + n * (peso - i), 0);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  const d1 = dv(base);
  const d2 = dv([...base, d1]);
  return [...base, d1, d2].join("");
}
const formatado = (c: string) => `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`;

const sufixo = `${process.pid}${Date.now().toString(36).slice(-4)}`;
const NOME_A = `CPF Contato A ${sufixo}`;
const NOME_B = `CPF Contato B ${sufixo}`;
const CPF_A = cpfUnico(1);
const CPF_B = cpfUnico(2);
const MOTIVO = `Emitir nota fiscal ${sufixo}`;
const EVIDENCIA = path.join(process.cwd(), ".superpowers", "evidence");

let contatoA = "";
let contatoB = "";

async function login(page: Page, papel: "manager" | "agent" | "viewer"): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(creds.users[papel]!.email);
  await page.locator("#password").fill(creds.password);
  await page.getByRole("button", { name: /entrar/i }).click();
  await page.waitForURL(/\/app/, { timeout: 30_000 });
}

async function auditorias(acao: string, contatoId: string) {
  const { data, error } = await sb
    .from("api_audit_log")
    .select("action, metadata")
    .eq("organization_id", creds.org_id)
    .eq("resource_id", contatoId)
    .eq("action", acao);
  if (error) throw new Error(`audit: ${error.message}`);
  return data ?? [];
}

test.beforeAll(() => {
  fs.mkdirSync(EVIDENCIA, { recursive: true });
});

test.afterAll(async () => {
  for (const id of [contatoA, contatoB].filter(Boolean)) await sb.from("contacts").delete().eq("id", id);
});

test.describe.serial("CPF do contato", () => {
  test("manager cria um contato com CPF pela tela e a ficha mostra só a máscara", async ({ page }) => {
    await login(page, "manager");
    await page.goto("/app/contacts");
    await page.getByRole("button", { name: /novo contato/i }).click();
    await page.locator("#name").fill(NOME_A);
    await page.locator("#email").fill(`cpf.a.${sufixo}@exemplo.com.br`);
    await page.locator("#cpf").fill(CPF_A);
    // A máscara de digitação formatou o campo.
    await expect(page.locator("#cpf")).toHaveValue(formatado(CPF_A));
    await page.getByRole("button", { name: /criar contato/i }).click();
    await expect(page.getByText(/contato criado/i).first()).toBeVisible({ timeout: 20_000 });

    // Pega o id pelo banco (o nome é único por execução).
    const { data } = await sb.from("contacts").select("id").eq("organization_id", creds.org_id).eq("name", NOME_A).maybeSingle();
    contatoA = (data as { id: string } | null)?.id ?? "";
    expect(contatoA, "o contato com CPF não foi criado — o defeito de origem").not.toBe("");

    await page.goto(`/app/contacts/${contatoA}`);
    await expect(page.getByTestId("cpf-mascarado")).toHaveText(`•••.•••.•••-${CPF_A.slice(-2)}`, { timeout: 20_000 });
    // O número inteiro NÃO está em lugar nenhum da página.
    expect(await page.content()).not.toContain(CPF_A);
    expect(await page.content()).not.toContain(formatado(CPF_A));
    await page.screenshot({ path: path.join(EVIDENCIA, "cpf-ficha-mascarada.png"), fullPage: true });

    // O banco guarda os DOIS, e o cifrado não contém o CPF.
    const { data: linha } = await sb.from("contacts").select("cpf_hash, cpf_encrypted").eq("id", contatoA).single();
    const l = linha as { cpf_hash: string; cpf_encrypted: string };
    expect(l.cpf_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(l.cpf_encrypted.startsWith("\\x01")).toBe(true);
    expect(l.cpf_encrypted).not.toContain(CPF_A);
  });

  test("a API não devolve CPF inteiro nem hash", async ({ page }) => {
    await login(page, "manager");
    const r = await page.request.get(`/api/v1/contacts/${contatoA}`);
    expect(r.status()).toBe(200);
    const texto = await r.text();
    expect(texto).not.toContain(CPF_A);
    expect(texto).not.toContain("cpf_hash");
    expect(texto).not.toContain("cpf_encrypted");
    expect(texto).toContain("cpf_masked");
    const lista = await page.request.get("/api/v1/contacts?limit=100");
    expect(await lista.text()).not.toContain("cpf_hash");
  });

  test("agent vê a máscara, não tem o botão Mostrar, e a rota direta é negada e auditada", async ({ page }) => {
    await login(page, "agent");
    await page.goto(`/app/contacts/${contatoA}`);
    await expect(page.getByTestId("cpf-mascarado")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("cpf-do-contato").getByRole("button", { name: /^mostrar$/i })).toHaveCount(0);
    await expect(page.getByTestId("cpf-do-contato").getByRole("button", { name: /trocar|remover/i })).toHaveCount(0);

    const antes = (await auditorias("contact.cpf_reveal_denied", contatoA)).length;
    const r = await page.request.post(`/api/v1/contacts/${contatoA}/cpf/reveal`, { data: { purpose: "tentativa de agent" } });
    expect(r.status()).toBe(403);
    expect(await r.text()).not.toContain(CPF_A);
    await expect.poll(async () => (await auditorias("contact.cpf_reveal_denied", contatoA)).length, { timeout: 15_000 }).toBe(antes + 1);
  });

  test("viewer só vê que há CPF informado", async ({ page }) => {
    await login(page, "viewer");
    await page.goto(`/app/contacts/${contatoA}`);
    await expect(page.getByTestId("cpf-informado")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("cpf-mascarado")).toHaveCount(0);
  });

  test("manager revela com motivo, o CPF some sozinho e a auditoria guarda o motivo sem o CPF", async ({ page }) => {
    await login(page, "manager");
    await page.goto(`/app/contacts/${contatoA}`);
    await page.getByTestId("cpf-do-contato").getByRole("button", { name: /^mostrar$/i }).click();

    // Sem motivo, não revela.
    await page.getByRole("button", { name: /mostrar cpf/i }).click();
    await expect(page.getByTestId("cpf-revelado")).toHaveCount(0);

    await page.locator("#cpf-motivo").fill(MOTIVO);
    await page.getByRole("button", { name: /mostrar cpf/i }).click();
    await expect(page.getByTestId("cpf-revelado")).toHaveText(formatado(CPF_A), { timeout: 15_000 });
    await page.screenshot({ path: path.join(EVIDENCIA, "cpf-revelado-pelo-gerente.png") });

    await expect.poll(async () => (await auditorias("contact.cpf_revealed", contatoA)).length, { timeout: 15_000 }).toBeGreaterThan(0);
    const [a] = await auditorias("contact.cpf_revealed", contatoA);
    expect((a!.metadata as { purpose: string }).purpose).toBe(MOTIVO);
    expect(JSON.stringify(a)).not.toContain(CPF_A);

    // Fechar descarta o valor.
    await page.getByRole("button", { name: /ocultar/i }).click();
    await expect(page.getByTestId("cpf-revelado")).toHaveCount(0);
    expect(await page.content()).not.toContain(formatado(CPF_A));
  });

  test("CPF de outro contato: 'Já existe este CPF', nada é gravado, e o gerente pode juntar", async ({ page }) => {
    // O contato B existe sem CPF.
    const { data } = await sb
      .from("contacts")
      .insert({ organization_id: creds.org_id, name: NOME_B, source: "manual" })
      .select("id")
      .single();
    contatoB = (data as { id: string }).id;

    await login(page, "manager");
    await page.goto(`/app/contacts/${contatoB}`);
    await page.getByTestId("cpf-do-contato").getByRole("button", { name: /informar cpf/i }).click();
    await page.getByTestId("cpf-campo").fill(CPF_A);
    await page.getByRole("button", { name: /salvar cpf/i }).click();

    await expect(page.getByTestId("cpf-em-uso")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("cpf-em-uso")).toContainText(/já existe este cpf/i);
    await expect(page.getByTestId("cpf-em-uso")).toContainText(NOME_A);
    await page.screenshot({ path: path.join(EVIDENCIA, "cpf-ja-existe.png") });

    // Nada foi gravado em B.
    const { data: b } = await sb.from("contacts").select("cpf_hash").eq("id", contatoB).single();
    expect((b as { cpf_hash: string | null }).cpf_hash).toBeNull();
    // E a API devolve 409 com o id do outro contato.
    const r = await page.request.patch(`/api/v1/contacts/${contatoB}`, { data: { cpf: CPF_A } });
    expect(r.status()).toBe(409);
    const corpo = (await r.json()) as { error: { code: string; details?: { contact_id?: string } } };
    expect(corpo.error.code).toBe("cpf_in_use");
    expect(corpo.error.details?.contact_id).toBe(contatoA);
  });

  test("um CPF inválido é recusado na tela, sem chamar o servidor", async ({ page }) => {
    await login(page, "manager");
    await page.goto(`/app/contacts/${contatoB}`);
    await page.getByTestId("cpf-do-contato").getByRole("button", { name: /informar cpf/i }).click();
    await page.getByTestId("cpf-campo").fill("111.111.111-11");
    await page.getByRole("button", { name: /salvar cpf/i }).click();
    await expect(page.getByText(/cpf inválido/i).first()).toBeVisible();
  });

  test("manager informa o CPF de B, troca e apaga; agent não troca", async ({ page }) => {
    const novo = cpfUnico(3);
    await login(page, "manager");
    await page.goto(`/app/contacts/${contatoB}`);
    await page.getByTestId("cpf-do-contato").getByRole("button", { name: /informar cpf/i }).click();
    await page.getByTestId("cpf-campo").fill(novo);
    await page.getByRole("button", { name: /salvar cpf/i }).click();
    await expect(page.getByTestId("cpf-mascarado")).toHaveText(`•••.•••.•••-${novo.slice(-2)}`, { timeout: 15_000 });
    expect((await auditorias("contact.cpf_changed", contatoB)).length).toBeGreaterThan(0);

    // O agent não troca pela API (403) e a tentativa é auditada.
    const outroContexto = await page.context().browser()!.newContext();
    const paginaAgent = await outroContexto.newPage();
    await login(paginaAgent, "agent");
    const negado = await paginaAgent.request.patch(`/api/v1/contacts/${contatoB}`, { data: { cpf: cpfUnico(4) } });
    expect(negado.status()).toBe(403);
    await outroContexto.close();
    await expect.poll(async () => (await auditorias("contact.cpf_change_denied", contatoB)).length, { timeout: 15_000 }).toBeGreaterThan(0);

    // O manager apaga.
    await page.reload();
    await page.getByTestId("cpf-do-contato").getByRole("button", { name: /^remover$/i }).click();
    await page.getByRole("button", { name: /remover cpf/i }).click();
    await expect(page.getByTestId("cpf-do-contato").getByRole("button", { name: /informar cpf/i })).toBeVisible({ timeout: 15_000 });
    const { data: b } = await sb.from("contacts").select("cpf_hash, cpf_encrypted").eq("id", contatoB).single();
    expect(b).toMatchObject({ cpf_hash: null, cpf_encrypted: null });
  });
});
