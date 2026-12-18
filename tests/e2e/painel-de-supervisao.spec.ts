/**
 * O PAINEL DE SUPERVISÃO pela tela, como um gerente o usaria (spec 72b, T3).
 *
 * Cada teste roda numa organização PRÓPRIA, criada aqui e apagada no fim: é o
 * estado de uma instalação fresca (sem conversa, sem agente de IA, sem
 * expediente) e não depende do que outras specs deixaram no banco compartilhado.
 * O service role só SEMEIA o estado de partida (conversa atribuída, presença) e
 * LÊ o que ficou gravado; toda ação de pessoa passa pela tela.
 *
 * - CA-01  o gerente chega pela porta (hub de Análise) e vê os números; o
 *          atendente não vê a porta e, digitando o endereço, volta à caixa.
 * - CA-14  organização sem conversa: zeros e TME "—".
 * - CA-04  o atendente finaliza uma conversa noutra janela e, no painel aberto
 *          do gerente, "Finalizados hoje" sobe 1 e "Em atendimento" cai 1 SEM
 *          recarregar; a conversa finalizada ontem não conta.
 *          O prazo aqui é o da releitura de 30 s, que não depende do socket: o
 *          prazo de 5 s do Realtime (CA-11) é medido à parte, em
 *          `painel-de-supervisao-tempo-real.spec.ts`, fora do CI pelo mesmo
 *          motivo de `inbox-tempo-real` (ver `FORA_DO_CI` no `e2e.yml`).
 * - CA-08  Online/Offline segue `attendant_availability.is_available`, também
 *          sem recarregar (CA-11, parte de 30 s); "chats abertos" é por pessoa.
 * - CA-12  em 390×844 a página não rola de lado e nenhum botão passa da borda.
 *
 * Evidência (capturas + medições) em `.superpowers/evidence/painel-de-supervisao/`.
 */
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";

const EVIDENCIA = path.join(process.cwd(), ".superpowers/evidence/painel-de-supervisao");
/** A releitura de presença e TME é de 30 s (`INTERVALO_DO_PAINEL_MS`); 5 s de folga para a leitura em si. */
const PRAZO_DA_RELEITURA_MS = 35_000;

/**
 * Prazo único: o relógio começa ANTES da ação que dispara a mudança e todas as
 * asserções seguintes consomem o que sobra dele. Prazos independentes por asserção
 * deixariam o teste passar depois do limite.
 *
 * - `restante(etapa)` FALHA quando o prazo já se esgotou: devolver um piso (1 ms)
 *   deixaria a última asserção passar se o contador já tivesse atualizado. (E
 *   `timeout: 0` no Playwright significa "sem limite", então zero nunca é devolvido.)
 * - `conferir()` vai DEPOIS da última asserção: o tempo total desde o início tem de
 *   caber no prazo, mesmo que cada etapa tenha passado dentro do seu pedaço.
 */
function prazoAPartirDeAgora(totalMs: number, nome: string) {
  const inicio = Date.now();
  const limite = inicio + totalMs;
  return {
    restante(etapa: string): number {
      const resta = limite - Date.now();
      if (resta <= 0) {
        throw new Error(
          `${nome}: o prazo de ${totalMs} ms esgotou antes de "${etapa}" (${Date.now() - inicio} ms desde o início)`,
        );
      }
      return resta;
    },
    conferir(): number {
      const gasto = Date.now() - inicio;
      expect(gasto, `${nome}: tempo total desde a ação`).toBeLessThanOrEqual(totalMs);
      return gasto;
    },
  };
}

const credenciais = credenciaisSupabaseDeTeste();
const db = createClient(credenciais.url, credenciais.serviceRole, { auth: { persistSession: false } });

const medicoes: Record<string, unknown> = {};

interface Pessoa {
  id: string;
  email: string;
  senha: string;
}

interface Cenario {
  org: string;
  gerente: Pessoa;
  atendente: Pessoa;
  canal: string;
}

async function inserir(tabela: string, valores: Record<string, unknown>): Promise<string> {
  const { data, error } = await db.from(tabela).insert(valores).select("id").single();
  if (error) throw new Error(`inserir em ${tabela}: ${error.message}`);
  return (data as { id: string }).id;
}

/**
 * O que já foi criado no banco, anotado NO INSTANTE em que a criação é
 * confirmada. A limpeza lê isto, e não o `Cenario`: o `Cenario` só existe se a
 * montagem inteira terminou, e é justamente quando ela falha no meio que sobra lixo.
 */
interface Registro {
  org?: string;
  usuarios: string[];
}

async function criarPessoa(registro: Registro, rotulo: string, nome: string): Promise<Pessoa> {
  const email = `${rotulo}-${randomUUID()}@supervisao.test`;
  const senha = `Local-${randomUUID()}!`;
  const { data, error } = await db.auth.admin.createUser({
    email,
    password: senha,
    email_confirm: true,
    user_metadata: { full_name: nome },
  });
  if (error || !data.user) throw new Error(`criar ${rotulo}: ${error?.message}`);
  registro.usuarios.push(data.user.id);
  return { id: data.user.id, email, senha };
}

async function montarCenario(registro: Registro): Promise<Cenario> {
  // `allSettled`, não `all`: se uma criação falha, a outra segue em voo e precisa
  // terminar (e se registrar) antes de a limpeza olhar o registro.
  const criadas = await Promise.allSettled([
    criarPessoa(registro, "gerente", "Gerente Supervisão"),
    criarPessoa(registro, "atendente", "Atendente Supervisão"),
  ]);
  const [gerente, atendente] = criadas.map((r) => {
    if (r.status === "rejected") throw r.reason;
    return r.value;
  }) as [Pessoa, Pessoa];
  const org = await inserir("organizations", {
    display_name: "Supervisão local",
    legal_name: "Supervisão local",
    slug: `supervisao-${randomUUID()}`,
    onboarded_at: new Date().toISOString(),
  });
  registro.org = org;
  const agora = new Date().toISOString();
  const membros = await db.from("user_organizations").insert([
    { organization_id: org, user_id: gerente.id, role: "manager", accepted_at: agora },
    { organization_id: org, user_id: atendente.id, role: "agent", accepted_at: agora },
  ]);
  if (membros.error) throw new Error(`membros: ${membros.error.message}`);
  const canal = await inserir("channel_sessions", {
    organization_id: org,
    waha_session_name: `supervisao-${randomUUID()}`,
    display_name: "Canal Supervisão",
    status: "WORKING",
    webhook_secret_encrypted: "\\x00",
  });
  return { org, gerente, atendente, canal };
}

/**
 * Tenta apagar TUDO o que o registro lista, mesmo que uma exclusão falhe, e
 * confere o `error` de cada uma. NÃO lança: dentro de um `finally`, um `throw`
 * aqui trocaria o erro real do teste pelo da limpeza. A falha vira anotação
 * `limpeza-falhou`, e o `afterEach` transforma-a em falha do teste só quando
 * o teste em si passou.
 */
async function desmontarCenario(registro: Registro): Promise<void> {
  const falhas: string[] = [];
  if (registro.org) {
    const { error } = await db.from("organizations").delete().eq("id", registro.org);
    if (error) falhas.push(`organizations ${registro.org}: ${error.message}`);
  }
  const usuarios = await Promise.allSettled(registro.usuarios.map((id) => db.auth.admin.deleteUser(id)));
  usuarios.forEach((r, k) => {
    const motivo = r.status === "rejected" ? String(r.reason) : r.value.error?.message;
    if (motivo) falhas.push(`usuário ${registro.usuarios[k]}: ${motivo}`);
  });
  if (falhas.length > 0) {
    test.info().annotations.push({ type: "limpeza-falhou", description: falhas.join("; ") });
  }
}

/**
 * Cada conversa com o SEU contato: o banco aceita uma conversa só por contato e
 * canal (`uniq_conversations_1to1_per_contact_session`).
 */
async function conversa(c: Cenario, campos: Record<string, unknown>): Promise<string> {
  const contato = await inserir("contacts", {
    organization_id: c.org,
    display_name: `Cliente ${randomUUID().slice(0, 6)}`,
    phone_number: `+55119${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
  });
  return inserir("conversations", {
    organization_id: c.org,
    contact_id: contato,
    channel_session_id: c.canal,
    ...campos,
  });
}

async function presenca(c: Cenario, userId: string, online: boolean): Promise<void> {
  const { error } = await db.from("attendant_availability").upsert(
    {
      organization_id: c.org,
      user_id: userId,
      is_available: online,
      last_heartbeat_at: new Date().toISOString(),
    },
    { onConflict: "organization_id,user_id" },
  );
  if (error) throw new Error(`presença: ${error.message}`);
}

async function entrar(page: Page, pessoa: Pessoa): Promise<void> {
  await page.goto("/login");
  await page.getByLabel(/e-?mail/i).fill(pessoa.email);
  await page.getByLabel(/senha/i).fill(pessoa.senha);
  await page.getByRole("button", { name: /entrar/i }).click();
  await page.waitForURL(/\/app(?:\/|$)/, { timeout: 30_000 });
}

async function janela(browser: Browser, largura = 1440, altura = 1000): Promise<Page> {
  const contexto = await browser.newContext({ viewport: { width: largura, height: altura } });
  return contexto.newPage();
}

async function captura(page: Page, nome: string): Promise<void> {
  fs.mkdirSync(EVIDENCIA, { recursive: true });
  await page.screenshot({ path: path.join(EVIDENCIA, `${nome}.png`), fullPage: true });
}

const valor = (page: Page, contador: string) => page.getByTestId(`contador-${contador}-valor`);

test.describe("painel de supervisão", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });

  // Limpeza que falhou reprova o teste que PASSOU; num teste que já falhou, o erro
  // dele é o que importa, e a anotação `limpeza-falhou` só o acompanha.
  test.afterEach(({}, testInfo) => {
    const limpeza = testInfo.annotations.find((a) => a.type === "limpeza-falhou");
    if (limpeza && testInfo.status === "passed") throw new Error(`limpeza do cenário falhou: ${limpeza.description}`);
  });

  test.afterAll(() => {
    fs.mkdirSync(EVIDENCIA, { recursive: true });
    fs.writeFileSync(path.join(EVIDENCIA, "medicoes.json"), JSON.stringify(medicoes, null, 2));
  });

  test("CA-01 e CA-14: o gerente chega pela porta de Análise e vê a organização vazia; o atendente não", async ({
    browser,
  }) => {
    const registro: Registro = { usuarios: [] };
    let c: Cenario | null = null;
    const gerente = await janela(browser);
    const atendente = await janela(browser);
    try {
      c = await montarCenario(registro);

      // A PORTA: o gerente acha a tela no hub de Análise, sem digitar endereço.
      await entrar(gerente, c.gerente);
      await gerente.goto("/app/analise");
      const porta = gerente.getByRole("link", { name: /Supervisão/ });
      await expect(porta).toBeVisible({ timeout: 30_000 });
      await porta.click();
      await gerente.waitForURL(/\/app\/supervisao$/);

      // CA-14: instalação fresca, nenhuma conversa.
      await expect(valor(gerente, "na-fila")).toHaveText("0", { timeout: 30_000 });
      await expect(valor(gerente, "em-atendimento")).toHaveText("0");
      await expect(valor(gerente, "finalizados-hoje")).toHaveText("0");
      await expect(valor(gerente, "tme")).toHaveText("—");
      await expect(gerente.getByText("Nenhuma sessão respondida hoje")).toBeVisible();
      // As duas pessoas `agent`+ aparecem, mesmo sem conversa (Q-5).
      await expect(gerente.getByTestId(`operador-${c.gerente.id}`)).toBeVisible();
      await expect(gerente.getByTestId(`operador-${c.atendente.id}`)).toContainText("Atendente Supervisão");
      await captura(gerente, "01-organizacao-vazia");

      // CA-01, o outro lado: o atendente não vê a porta e, digitando, volta à caixa.
      await entrar(atendente, c.atendente);
      await atendente.goto("/app/analise");
      await expect(atendente.getByRole("heading").first()).toBeVisible({ timeout: 30_000 });
      await expect(atendente.getByRole("link", { name: /Supervisão/ })).toHaveCount(0);
      await atendente.goto("/app/supervisao");
      await atendente.waitForURL(/\/app\/inbox/, { timeout: 30_000 });
      medicoes.ca01_atendente_volta_para = new URL(atendente.url()).pathname;
    } finally {
      await gerente.context().close().catch(() => undefined);
      await atendente.context().close().catch(() => undefined);
      await desmontarCenario(registro);
    }
  });

  test("CA-04 e CA-08: o atendente finaliza, a presença muda, e o painel aberto acompanha sem recarregar", async ({
    browser,
  }) => {
    const registro: Registro = { usuarios: [] };
    let c: Cenario | null = null;
    const gerente = await janela(browser);
    const atendente = await janela(browser);
    try {
      c = await montarCenario(registro);
      // Em atendimento com o atendente, e uma conversa finalizada ONTEM (não conta).
      const aFinalizar = await conversa(c, { status: "open", assigned_to_user_id: c.atendente.id });
      const ontem = new Date(Date.now() - 36 * 60 * 60 * 1000).toISOString();
      const deOntem = await conversa(c, { status: "closed", status_changed_at: ontem });
      const gravado = await db.from("conversations").select("status_changed_at").eq("id", deOntem).single();
      // A premissa: o banco guardou o "ontem" pedido (um gatilho que regravasse now() anularia o caso).
      expect(new Date((gravado.data as { status_changed_at: string }).status_changed_at).getTime()).toBeLessThan(
        Date.now() - 24 * 60 * 60 * 1000,
      );
      await presenca(c, c.atendente.id, true);

      await entrar(gerente, c.gerente);
      await gerente.goto("/app/supervisao");
      await expect(valor(gerente, "em-atendimento")).toHaveText("1", { timeout: 30_000 });
      await expect(valor(gerente, "finalizados-hoje")).toHaveText("0");
      const linhaDoAtendente = gerente.getByTestId(`operador-${c.atendente.id}`);
      await expect(linhaDoAtendente).toContainText("Online");
      await expect(linhaDoAtendente.getByRole("cell").nth(2)).toHaveText("1");
      await expect(gerente.getByTestId(`operador-${c.gerente.id}`).getByRole("cell").nth(2)).toHaveText("0");
      await captura(gerente, "02-antes-de-finalizar");

      // A tela do gerente fica ABERTA daqui em diante: nenhum reload até o fim do teste.
      let recarregou = false;
      gerente.on("framenavigated", (f) => {
        if (f === gerente.mainFrame()) recarregou = true;
      });

      // CA-04: o atendente finaliza pela tela dele.
      await entrar(atendente, c.atendente);
      await atendente.goto(`/app/inbox/${aFinalizar}`);
      atendente.on("dialog", (d) => void d.accept());
      const finalizar = atendente.getByRole("button", { name: "Finalizar atendimento", exact: true });
      await expect(finalizar).toBeVisible({ timeout: 30_000 });
      const prazo = prazoAPartirDeAgora(PRAZO_DA_RELEITURA_MS, "CA-04");
      await finalizar.click();
      await expect
        .poll(async () => (await db.from("conversations").select("status").eq("id", aFinalizar).single()).data?.status, {
          timeout: prazo.restante("status closed no banco"),
        })
        .toBe("closed");

      await expect(valor(gerente, "finalizados-hoje")).toHaveText("1", {
        timeout: prazo.restante("finalizados-hoje"),
      });
      await expect(valor(gerente, "em-atendimento")).toHaveText("0", { timeout: prazo.restante("em-atendimento") });
      await expect(linhaDoAtendente.getByRole("cell").nth(2)).toHaveText("0", {
        timeout: prazo.restante("chats abertos do atendente"),
      });
      medicoes.ca04_ms_ate_o_painel_mostrar = prazo.conferir();
      await captura(gerente, "03-depois-de-finalizar");
      await atendente.context().close();

      // CA-08: a presença muda no banco e o painel aberto mostra em até 30 s.
      const prazoPresenca = prazoAPartirDeAgora(PRAZO_DA_RELEITURA_MS, "CA-08");
      await presenca(c, c.atendente.id, false);
      await expect(linhaDoAtendente).toContainText("Offline", { timeout: prazoPresenca.restante("Offline") });
      medicoes.ca08_ms_ate_offline = prazoPresenca.conferir();
      await captura(gerente, "04-atendente-offline");

      expect(recarregou, "o painel do gerente não pode ter sido recarregado").toBe(false);
    } finally {
      await gerente.context().close().catch(() => undefined);
      await atendente.context().close().catch(() => undefined);
      await desmontarCenario(registro);
    }
  });

  test("CA-12: em 390×844 a página não rola de lado e nenhum botão passa da borda", async ({ browser }) => {
    const registro: Registro = { usuarios: [] };
    let c: Cenario | null = null;
    const gerente = await janela(browser, 390, 844);
    try {
      c = await montarCenario(registro);
      await conversa(c, { status: "open", assigned_to_user_id: c.atendente.id });
      await presenca(c, c.atendente.id, true);

      await entrar(gerente, c.gerente);
      await gerente.goto("/app/supervisao");
      await expect(valor(gerente, "em-atendimento")).toHaveText("1", { timeout: 30_000 });
      // Na coluna estreita a tabela vira cartões.
      await expect(gerente.getByTestId("operadores-cartoes")).toBeVisible();
      await expect(gerente.getByTestId("operadores-tabela")).toBeHidden();

      const medida = await gerente.evaluate(() => {
        const doc = document.documentElement;
        const largura = window.innerWidth;
        // Só dentro do `<main>` do AppShell: o menu lateral do celular mora fora da
        // tela quando fechado, e os links dele contariam como "passando da borda".
        const passam = [...(document.querySelector("main") ?? document.body).querySelectorAll("button, a")]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          })
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.left < -0.5 || r.right > largura + 0.5;
          })
          .map((el) => (el.textContent ?? el.getAttribute("aria-label") ?? el.tagName).trim().slice(0, 40));
        return { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth, passam };
      });
      // O nome do operador cabe inteiro no cartão. Lado a lado com a última
      // atividade ele virava "Atendente S…" (achado da T3, medido na captura).
      const nome = gerente.getByTestId(`operador-cartao-nome-${c.atendente.id}`);
      await expect(nome).toHaveText("Atendente Supervisão");
      const caixaDoNome = await nome.evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        textOverflow: getComputedStyle(el).textOverflow,
      }));
      medicoes.ca12 = { ...medida, nome: caixaDoNome };
      await captura(gerente, "05-390x844");
      expect(medida.scrollWidth).toBeLessThanOrEqual(medida.clientWidth);
      expect(medida.passam).toEqual([]);
      expect(caixaDoNome.scrollWidth, "o nome do operador transborda a caixa dele").toBeLessThanOrEqual(
        caixaDoNome.clientWidth,
      );
      expect(caixaDoNome.textOverflow).not.toBe("ellipsis");
    } finally {
      await gerente.context().close().catch(() => undefined);
      await desmontarCenario(registro);
    }
  });
});
