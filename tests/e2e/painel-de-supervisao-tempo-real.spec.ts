/**
 * CA-11 do painel de supervisão (spec 72b, T3): mudança numa conversa chega ao
 * painel aberto em ATÉ 5 s — o que só o Realtime faz, porque a releitura é de 30 s.
 *
 * Fora do CI (`FORA_DO_CI` no `e2e.yml`) pelo mesmo motivo de `inbox-tempo-real`
 * e `expediente-e-setor-tempo-real`: depende do socket Realtime de pé e do foco
 * da janela, e o CI já perdeu entrega sem causa conhecida. A parte que NÃO
 * depende do socket (o número sobe sem recarregar, em até 35 s) roda no gate,
 * em `painel-de-supervisao.spec.ts`.
 *
 * Sabotagem que esta spec tem de pegar (`03-testes.md`): desligar a assinatura
 * de `conversations` no hook. Aí só a releitura de 30 s atualiza, e o prazo de
 * 5 s estoura.
 *
 * A mudança vem do service role, e não de uma segunda pessoa na tela, de
 * propósito: o que se mede aqui é o caminho banco → Realtime → painel, sem o
 * tempo de login e de clique de outra janela dentro do cronômetro.
 */
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";
import { prazoAPartirDeAgora } from "./helpers/prazo-unico";

const EVIDENCIA = path.join(process.cwd(), ".superpowers/evidence/painel-de-supervisao");
const PRAZO_DO_REALTIME_MS = 5_000;

const credenciais = credenciaisSupabaseDeTeste();
const db = createClient(credenciais.url, credenciais.serviceRole, { auth: { persistSession: false } });

async function inserir(tabela: string, valores: Record<string, unknown>): Promise<string> {
  const { data, error } = await db.from(tabela).insert(valores).select("id").single();
  if (error) throw new Error(`inserir em ${tabela}: ${error.message}`);
  return (data as { id: string }).id;
}

test("CA-11: finalizar uma conversa aparece no painel aberto em até 5 s", async ({ browser }) => {
  test.setTimeout(180_000);
  const email = `gerente-rt-${randomUUID()}@supervisao.test`;
  const senha = `Local-${randomUUID()}!`;
  let org = "";
  let gerenteId = "";
  const contexto = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await contexto.newPage();
  try {
    const criado = await db.auth.admin.createUser({ email, password: senha, email_confirm: true });
    if (criado.error || !criado.data.user) throw new Error(`criar gerente: ${criado.error?.message}`);
    gerenteId = criado.data.user.id;
    org = await inserir("organizations", {
      display_name: "Supervisão tempo real",
      legal_name: "Supervisão tempo real",
      slug: `supervisao-rt-${randomUUID()}`,
      onboarded_at: new Date().toISOString(),
    });
    const membro = await db
      .from("user_organizations")
      .insert({ organization_id: org, user_id: gerenteId, role: "manager", accepted_at: new Date().toISOString() });
    if (membro.error) throw new Error(`membro: ${membro.error.message}`);
    const contato = await inserir("contacts", {
      organization_id: org,
      display_name: "Cliente Tempo Real",
      phone_number: `+55119${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
    });
    const canal = await inserir("channel_sessions", {
      organization_id: org,
      waha_session_name: `supervisao-rt-${randomUUID()}`,
      status: "WORKING",
      webhook_secret_encrypted: "\\x00",
    });
    const conversa = await inserir("conversations", {
      organization_id: org,
      contact_id: contato,
      channel_session_id: canal,
      status: "open",
      assigned_to_user_id: gerenteId,
    });

    await page.goto("/login");
    await page.getByLabel(/e-?mail/i).fill(email);
    await page.getByLabel(/senha/i).fill(senha);
    await page.getByRole("button", { name: /entrar/i }).click();
    await page.waitForURL(/\/app(?:\/|$)/, { timeout: 30_000 });
    await page.goto("/app/supervisao");
    await expect(page.getByTestId("contador-em-atendimento-valor")).toHaveText("1", { timeout: 30_000 });
    // Dá tempo de o canal assinar antes de cronometrar: medir o handshake não é o CA-11.
    await page.waitForTimeout(3_000);

    // Um prazo único de 5 s, aberto ANTES do UPDATE: o tempo do banco também conta, e a
    // asserção recebe só o que sobra. Esgotado, reprova (não há piso); e o total é conferido
    // depois, para um UPDATE lento seguido de um contador tardio não somar 5 s + 5 s.
    const prazo = prazoAPartirDeAgora(PRAZO_DO_REALTIME_MS, "CA-11");
    const { error } = await db.from("conversations").update({ status: "closed" }).eq("id", conversa);
    if (error) throw new Error(`finalizar: ${error.message}`);
    await expect(page.getByTestId("contador-finalizados-hoje-valor")).toHaveText("1", {
      timeout: prazo.restante("finalizados-hoje"),
    });
    const ms = prazo.conferir();
    fs.mkdirSync(EVIDENCIA, { recursive: true });
    fs.writeFileSync(path.join(EVIDENCIA, "medicoes-tempo-real.json"), JSON.stringify({ ca11_ms: ms }, null, 2));
  } finally {
    await contexto.close().catch(() => undefined);
    // Tenta apagar TUDO e confere o `error` de cada exclusão. NÃO lança: dentro de um
    // `finally`, um `throw` trocaria o erro real do teste pelo da limpeza. A falha vira a
    // anotação `limpeza-falhou`, e o `afterEach` a transforma em falha só se o teste passou.
    const falhas: string[] = [];
    if (org) {
      const { error } = await db.from("organizations").delete().eq("id", org);
      if (error) falhas.push(`organizations ${org}: ${error.message}`);
    }
    if (gerenteId) {
      const motivo = await db.auth.admin.deleteUser(gerenteId).then(
        (r) => r.error?.message,
        (e: unknown) => String(e),
      );
      if (motivo) falhas.push(`usuário ${gerenteId}: ${motivo}`);
    }
    if (falhas.length > 0) {
      test.info().annotations.push({ type: "limpeza-falhou", description: falhas.join("; ") });
    }
  }
});

test.afterEach(({}, testInfo) => {
  const limpeza = testInfo.annotations.find((a) => a.type === "limpeza-falhou");
  if (limpeza && testInfo.status === "passed") throw new Error(`limpeza do cenário falhou: ${limpeza.description}`);
});
